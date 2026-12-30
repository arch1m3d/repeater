// The page itself: the live link, pages of widgets, automatic page changes and alerts.

import * as F from './fields.js';
import { TYPES, el } from './widgets.js';
import { THEMES, CONTEXTS, defaultLayout } from './defaults.js';
import { startEditor } from './editor.js';

const $ = s => document.querySelector(s);
const COLS = 24;

const store = {
  get(k, d) { try { const v = localStorage.getItem('repeater.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('repeater.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const hash = new URLSearchParams(location.hash.slice(1));

export const app = {
  layout: null, rev: 0, frame: null, fields: new Map(), known: [], live: new Set(), holdable: new Set(),
  status: { state: 'lost', message: 'Connecting to Repeater' }, me: { local: false, canPress: false },
  units: {}, colors: {}, font: 'B612, sans-serif', textScale: 1, history: new Map(), log: [], editing: false,
  page: null, pinned: hash.has('page'), context: '',
  device: { auto: true, sound: true, bar: true, hz: 30, dim: 100, hide: false, awake: true, ...store.get('device', {}) },
  field: id => app.fields.get(id),
  clock: () => app.lastFrameAt && app.status.state !== 'live' ? app.lastFrameAt : Date.now(),
};

// ---------------------------------------------------------------- talking to Repeater

export async function api(method, path, body) {
  let r;
  try {
    r = await fetch('/api/' + path, { method, headers: method === 'GET' ? {} : { 'X-Repeater': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('Repeater is not running'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Error ' + r.status), { status: r.status });
  return j;
}

let toastT = [];
app.toast = msg => {
  const box = $('#toasts');
  if (box.lastChild?.textContent === msg) box.lastChild.remove();
  const d = el('div', '', msg); box.append(d);
  while (box.children.length > 3) box.firstChild.remove();
  toastT.push(setTimeout(() => d.remove(), 3200));
};

app.canPress = a => app.me.canPress && app.live.has(a);
app.explain = a => app.toast(!app.me.canPress ? 'This device may only watch' : !app.frame && app.status.state !== 'waiting' ? 'Not connected to the game' : app.status.actionsMessage || 'The game does not offer this action');
app.press = async (action, hold, node) => {
  const mark = r => { if (!node) return; node.dataset.hit = r; setTimeout(() => delete node.dataset.hit, 350); };
  try { await api('POST', 'press', { action, holdMs: app.holdable.has(action) ? hold : 0 }); mark('ok'); }
  catch (e) { mark('no'); app.toast(e.message); }
};

let es = null;
function connect() {
  es?.close();
  es = new EventSource('/api/stream?hz=' + app.device.hz);
  es.addEventListener('status', e => { app.status = JSON.parse(e.data); if (app.status.actionsRev !== app.actRev) loadActions(); showStatus(); dirty = true; });
  es.addEventListener('frame', e => onFrame(JSON.parse(e.data)));
  es.addEventListener('noframe', () => { app.frame = null; onNoFrame(); });
  es.addEventListener('layout', e => { app.serverRev = Number(e.data); syncLayout(); });
  es.addEventListener('log', e => {
    const m = JSON.parse(e.data), last = app.log.length ? app.log[app.log.length - 1].id : 0;
    if (m.history) app.log = m.entries; else app.log.push(...m.entries.filter(x => x.id > last));
    if (app.log.length > 200) app.log.splice(0, app.log.length - 200);
    dirty = true;
  });
  es.onerror = async () => {
    app.status = { state: 'lost', message: 'Lost contact with Repeater. Is its window still open?' }; app.frame = null; onNoFrame(); showStatus();
    if (es.readyState === EventSource.CLOSED) {
      const mine = es;
      setTimeout(async () => { if (es !== mine) return; try { app.me = await api('GET', 'me'); connect(); } catch (x) { x.status === 401 ? pairing() : es.onerror(); } }, 2000);
    }
  };
}
app.reconnectStream = connect;

async function loadActions() {
  app.actRev = app.status.actionsRev;
  try {
    const a = await api('GET', 'actions');
    app.live = new Set(a.live.map(x => x.name));
    const all = new Map([...a.known, ...a.live].map(x => [x.name, x]));
    app.known = [...all.values()]; app.holdable = new Set(app.known.filter(x => x.holdable).map(x => x.name));
    dirty = true;
  } catch { app.actRev = -1; }
}

// ---------------------------------------------------------------- frames

let dirty = true;
let widgets = [];
let charted = new Set();
function onFrame(f) {
  app.frame = f; app.lastFrameAt = Date.now(); dirty = true;
  const now = app.lastFrameAt;
  for (const id of charted) {
    let h = app.history.get(id); if (!h) app.history.set(id, h = []);
    if (h.length && now - h[h.length - 1].t < 90) continue;
    let v = app.field(id)?.get(f); if (v && typeof v === 'object') v = v.current;
    h.push({ t: now, v: v === undefined || v === null ? null : Number(v) });
    if (h.length > 7500) h.splice(0, 500);
  }
  follow(f); alerts(f); welcome();
}
function onNoFrame() { dirty = true; ctxWant = ''; alerts(null); welcome(); }

const FALLBACK = { missile: ['combat', 'pilot'], combat: ['pilot'], mining: ['pilot', 'crew'], salvage: ['pilot', 'crew'], scanning: ['pilot', 'crew'], refuel: ['pilot', 'crew'], quantum: ['pilot'], turret: ['combat', 'crew'], crew: ['pilot'], eva: ['foot'] };
let ctxWant = '', ctxSince = 0;
function follow(f) {
  const c = F.contextOf(f), now = Date.now();
  if (c !== ctxWant) { ctxWant = c; ctxSince = now; }
  if (!c || c === app.context || now - ctxSince < 800) return; // let it settle
  app.context = c;
  if (!app.device.auto || app.pinned || app.editing) return;
  for (const k of [c, ...(FALLBACK[c] || [])]) {
    const p = app.layout.pages.find(p => p.when.includes(k));
    if (p) { if (p.id !== app.page?.id) app.show(p.id); return; }
  }
}

// ---------------------------------------------------------------- alerts

const active = new Map();
// The passive display sounds the same alerts. While it does, this window stays quiet.
let displayHeard = 0;
try { new BroadcastChannel('repeater').onmessage = e => { if (e.data === 'display-sound') displayHeard = Date.now(); }; } catch { /* old browser */ }
let audio = null;
function beep(level) {
  try {
    audio ||= new AudioContext(); if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    for (let i = 0; i < (level === 'bad' ? 3 : 1); i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = level === 'bad' ? 880 : 520; o.type = 'triangle';
      g.gain.setValueAtTime(0, t + i * .18); g.gain.linearRampToValueAtTime(.25, t + i * .18 + .01); g.gain.exponentialRampToValueAtTime(.001, t + i * .18 + .14);
      o.connect(g).connect(audio.destination); o.start(t + i * .18); o.stop(t + i * .18 + .16);
    }
  } catch { /* no sound device */ }
}
app.beep = beep;
function alerts(f) {
  const now = Date.now(), box = $('#alerts');
  for (const a of app.layout?.alerts || []) {
    const on = a.on && f && app.status.state === 'live' && F.alertTrue(a, f, app.fields, app.units), cur = active.get(a.id);
    if (on && !cur) {
      const d = el('div', '', a.text || app.field(a.field)?.name || 'Alert'); d.dataset.level = a.level; box.append(d); active.set(a.id, { d, t: now });
      if (a.sound && app.device.sound && now - displayHeard > 5000) beep(a.level);
    } else if (on) cur.t = now;
    else if (cur && (!f || now - cur.t > 1500)) { cur.d.remove(); active.delete(a.id); } // flashing lamps blink; do not flicker with them
  }
  for (const [id, x] of active) if (!app.layout.alerts.some(a => a.id === id)) { x.d.remove(); active.delete(id); }
}

// ---------------------------------------------------------------- layout

const str = (v, d, n = 200) => typeof v === 'string' ? v.slice(0, n) : d;
const int = (v, d, a, b) => Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : d;
export const newId = () => Math.random().toString(36).slice(2, 10);

// clean accepts any JSON, so an edited or shared file cannot break the page.
export function clean(l) {
  const d = defaultLayout(), hex = /^#[0-9a-f]{6}$/i;
  if (!l || !Array.isArray(l.pages) || !l.pages.length) return d;
  const over = {}; for (const k of Object.keys(THEMES.deck)) if (k !== 'name' && hex.test(l.theme?.over?.[k])) over[k] = l.theme.over[k];
  // Layouts from before the hologram style move to it, unless their colours were chosen by hand.
  const old = !(l.v >= 2), base = Object.hasOwn(THEMES, l.theme?.base ?? '') ? l.theme.base : 'holo', move = old && base === 'deck' && !Object.keys(over).length;
  const units = {}; for (const k in F.DIMS) if (Object.hasOwn(F.DIMS[k].units, l.units?.[k] ?? '')) units[k] = l.units[k];
  const seen = new Set(), uid = v => { v = str(v, '', 40).replace(/[^\w-]/g, ''); while (!v || seen.has(v)) v = newId(); seen.add(v); return v; };
  const strings = v => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 60) : [];
  const opts = o => {
    const out = {}; if (!o || typeof o !== 'object') return out;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'fields') out.fields = strings(v);
      else if (k === 'buttons') out.buttons = (Array.isArray(v) ? v : []).filter(b => b && typeof b.action === 'string').slice(0, 80).map(b => ({ action: b.action, ...(str(b.label, '', 40) && { label: str(b.label, '', 40) }), ...(int(b.hold, 0, 0, 10000) && { hold: int(b.hold, 0, 0, 10000) }), ...(typeof b.lit === 'string' && b.lit && { lit: b.lit }), ...(typeof b.is === 'string' && b.is && { is: b.is }) }));
      else if (typeof v === 'string') out[k] = v.slice(0, 4000);
      else if (typeof v === 'boolean' || Number.isFinite(v)) out[k] = v;
    }
    return out;
  };
  return {
    v: 2, style: l.style === 'plain' ? 'plain' : 'holo', theme: { base: move ? 'holo' : base, over }, units,
    textScale: Math.max(.7, Math.min(1.6, +l.textScale || 1)), gap: int(l.gap, 4, 0, 16),
    alerts: (Array.isArray(l.alerts) ? l.alerts : []).slice(0, 50).filter(a => a && typeof a.field === 'string').map(a => ({ id: uid(a.id), on: a.on !== false, field: a.field, op: ['below', 'above', 'is', 'isnot'].includes(a.op) ? a.op : 'below', value: typeof a.value === 'number' ? a.value : str(a.value, '', 80), text: str(a.text, '', 120), full: typeof a.full === 'boolean' ? a.full : a.field.endsWith('annunciators.misl'), level: a.level === 'bad' ? 'bad' : 'warn', sound: !!a.sound })),
    pages: l.pages.filter(p => p && typeof p === 'object').slice(0, 40).map(p => ({
      id: uid(p.id), name: str(p.name, 'Page', 40) || 'Page', rows: int(p.rows, 14, 4, 60), when: strings(p.when).filter(x => Object.hasOwn(CONTEXTS, x)),
      widgets: (Array.isArray(p.widgets) ? p.widgets : []).filter(w => w && typeof w.type === 'string').slice(0, 80).map(w => {
        const ww = int(w.w, 6, 2, COLS);
        return { id: uid(w.id), type: w.type, title: str(w.title, '', 80), x: int(w.x, 0, 0, COLS - ww), y: int(w.y, 0, 0, 200), w: ww, h: int(w.h, 4, 1, 60), opts: opts(w.opts), ...(w.plain === true && { plain: true }), ...(+w.scale && +w.scale !== 1 && { scale: Math.max(.6, Math.min(1.6, +w.scale)) }), ...(hex.test(w.accent) && { accent: w.accent }) };
      }),
    })),
  };
}

let saving = false, pending = false, saveT = 0;
app.save = () => { pending = true; clearTimeout(saveT); saveT = setTimeout(flush, 500); recount(); };
async function flush() {
  if (saving || !pending) return;
  saving = true; pending = false;
  try { app.rev = (await api('PUT', 'layout', { rev: app.rev, layout: app.layout })).rev; }
  catch (e) {
    if (e.status === 409) { app.toast(e.message + '. Showing that version.'); saving = false; await loadLayout(); return; }
    app.toast('Not saved yet: ' + e.message);
    saving = false; pending = true; clearTimeout(saveT); saveT = setTimeout(flush, 5000); return;
  }
  saving = false;
  if (pending) { clearTimeout(saveT); saveT = setTimeout(flush, 500); } else syncLayout();
}
addEventListener('pagehide', () => { if (pending) fetch('/api/layout', { method: 'PUT', keepalive: true, headers: { 'X-Repeater': '1' }, body: JSON.stringify({ rev: app.rev, layout: app.layout }) }).catch(() => {}); });
function syncLayout() { if (!saving && !pending && app.serverRev !== undefined && app.serverRev > app.rev) loadLayout(); }
async function loadLayout() {
  const r = await api('GET', 'layout');
  app.rev = r.rev; app.layout = clean(r.layout); app.onLayout?.(); applyLook(); recount(); app.show(app.page?.id);
}
function recount() {
  charted = new Set();
  for (const p of app.layout.pages) for (const w of p.widgets) if (w.type === 'strips') for (const id of w.opts.fields || []) charted.add(id);
  for (const id of app.history.keys()) if (!charted.has(id)) app.history.delete(id);
}

export function applyLook() {
  const t = { ...THEMES[app.layout.theme.base], ...app.layout.theme.over }, r = document.documentElement.style;
  for (const k in t) if (k !== 'name') r.setProperty('--' + k, t[k]);
  r.setProperty('--ts', app.layout.textScale); r.setProperty('--gap', app.layout.gap + 'px');
  const holo = app.layout.style !== 'plain'; document.documentElement.dataset.style = holo ? 'holo' : 'plain'; app.holo = holo;
  app.font = holo ? 'Oxanium, sans-serif' : 'B612, sans-serif';
  app.colors = { ...t, series: [t.accent] }; app.units = app.layout.units; app.textScale = app.layout.textScale;
  $('#root').style.opacity = app.device.dim / 100;
  document.querySelector('meta[name=color-scheme]').content = app.layout.theme.base === 'day' ? 'light' : 'dark';
  document.documentElement.style.colorScheme = app.layout.theme.base === 'day' ? 'light' : 'dark';
  for (const x of widgets) if (x.W) x.view.resize?.(x.W, x.H);
  dirty = true;
}
app.setDevice = (k, v) => { app.device[k] = v; store.set('device', app.device); showBar(); applyLook(); if (k === 'hz') connect(); if (k === 'awake') wake(); };

// ---------------------------------------------------------------- drawing a page

const stage = $('#stage'), grid = el('div'); grid.id = 'grid'; stage.append(grid);
const sizes = new ResizeObserver(list => { for (const e of list) { const x = e.target._w; if (!x) continue; x.W = e.contentRect.width; x.H = e.contentRect.height; x.view.resize?.(x.W, x.H); } dirty = true; });

export const rowsOf = p => Math.max(p.rows, ...p.widgets.map(w => w.y + w.h));
export function placeAt(n, w) { for (const k of ['x', 'y', 'w', 'h']) n.style.setProperty('--' + k, w[k]); n.style.order = w.y * COLS + w.x; }

app.build = w => {
  const n = el('section', 'w'), box = el('div', 'w-in'), body = el('div', 'w-body'), t = TYPES[w.type];
  n.dataset.id = w.id; placeAt(n, w); if (w.plain) n.dataset.plain = '1';
  if (w.title) { box.append(el('h3', '', w.title)); n.setAttribute('aria-label', w.title); } else n.setAttribute('aria-label', t?.name || 'Widget');
  if (w.scale) n.style.setProperty('--scale', w.scale);
  if (w.accent) n.style.setProperty('--accent', w.accent);
  box.append(body); n.append(box, el('div', 'rs'));
  let view;
  try { view = t ? t.make(body, w, app) : { update() {} }; if (!t) body.append(el('p', 'hint', `This version has no "${w.type}" widget.`)); }
  catch (e) { console.error(e); body.replaceChildren(el('p', 'hint', 'This widget could not be drawn. Check its settings.')); view = { update() {} }; }
  const x = { w, n, body, view }; body._w = x; sizes.observe(body);
  return x;
};
app.show = id => {
  const p = app.layout.pages.find(p => p.id === id) || app.layout.pages[0], changed = app.page?.id !== p.id;
  app.page = p; for (const x of widgets) sizes.unobserve(x.body);
  widgets = p.widgets.map(app.build); grid.replaceChildren(...widgets.map(x => x.n)); app.fitRows();
  if (changed && !app.pinned) store.set('page', p.id);
  tabs(); if (changed) { app.onPage?.(); grid.classList.remove('enter'); void grid.offsetWidth; grid.classList.add('enter'); }
  dirty = true;
};
app.fitRows = () => { grid.style.setProperty('--rows', rowsOf(app.page)); };
app.redraw = id => {
  const i = widgets.findIndex(x => x.w.id === id); if (i < 0) return;
  const w = app.page.widgets.find(w => w.id === id), old = widgets[i]; sizes.unobserve(old.body);
  widgets[i] = app.build(w); if (old.n.classList.contains('sel')) widgets[i].n.classList.add('sel'); old.n.replaceWith(widgets[i].n); dirty = true;
};
app.node = id => widgets.find(x => x.w.id === id)?.n;

function tabs() {
  const box = $('#tabs'); box.replaceChildren();
  for (const p of app.layout.pages) {
    const b = el('button', '', p.name); b.type = 'button'; if (p.id === app.page.id) b.setAttribute('aria-current', 'page');
    b.onclick = () => app.show(p.id); box.append(b);
  }
  box.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.title = app.page.name + ' | Repeater';
}
app.tabs = tabs;

function paint(now) {
  const f = app.frame;
  for (const x of widgets) {
    try { x.view.update(f, now); } catch (e) { if (!x.bad) { x.bad = true; console.error(x.w.type, e); } }
  }
}
let lastTick = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (dirty) { dirty = false; lastTick = now; paint(now); }
  else if (now - lastTick > 250) { lastTick = now; for (const x of widgets) if (TYPES[x.w.type] && x.view.tick) try { x.view.update(app.frame, now); } catch { /* reported in paint */ } }
}

function measure() { document.body.classList.toggle('stack', innerWidth < 700 && innerHeight > innerWidth); }
addEventListener('resize', measure); measure();

// ---------------------------------------------------------------- status, first steps, bar

const WORDS = { connecting: 'Connecting', offline: 'Game not found', passphrase: 'Passphrase needed', waiting: 'Waiting for the game', live: 'Live', stale: 'No new data', lost: 'Repeater stopped' };
function showStatus() {
  const s = app.status, b = $('#status'), demo = s.demo && s.state === 'live'; b.dataset.s = demo ? 'demo' : s.state;
  b.querySelector('span').textContent = demo ? 'Demo flight' : (WORDS[s.state] || s.state) + (s.state === 'live' && s.hz ? `, ${Math.round(s.hz)} Hz` : '');
  b.title = s.message || ''; document.body.classList.toggle('stale', s.state === 'stale'); app.onStatus?.(); welcome();
}

let dismissed = false, wKey = '';
function welcome() {
  const s = app.status, need = !app.frame && !dismissed && !app.editing && s.state !== 'lost' && s.state !== 'connecting' && !(s.demo && s.state !== 'offline');
  const key = need ? s.state + s.message + app.me.local : '';
  if (key === wKey) return; wKey = key; $('.welcome')?.remove();
  if (!need) return;
  const box = el('div', 'welcome'), c = el('div'); box.append(c);
  const btn = (t, f, m) => { const b = el('button', 'btn' + (m ? ' main' : ''), t); b.type = 'button'; b.onclick = f; return b; };
  c.append(el('h1', '', { offline: 'Star Citizen is not answering yet', passphrase: 'Paste the telemetry passphrase', waiting: 'Connected to the game' }[s.state] || 'Not connected'), el('p', '', s.message));
  if (!app.me.local) c.append(el('p', 'sub', 'Finish the setup on the computer that runs the game.'));
  else if (s.state !== 'waiting') {
    if (s.state === 'offline') {
      const ol = el('ol');
      for (const t of ['In the game, open Options, then "Comms, FOIP, VR & Head Tracking", and scroll to the end.', 'Set Game Telemetry to Yes.', 'For working buttons, also set Game Telemetry Actions to Yes. For FPS and server data, set Game Telemetry Debug Info to Yes.', 'Load into the universe. Repeater connects by itself.']) ol.append(el('li', '', t));
      c.append(ol);
    }
    const l = el('div', 'line'), i = el('input', 'inp'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = 'Game Telemetry Passphrase'; i.setAttribute('aria-label', 'Game Telemetry Passphrase');
    const go = async () => { try { await api('PUT', 'setup', { passphrase: i.value }); app.toast('Passphrase saved'); } catch (e) { app.toast(e.message); } };
    i.onkeydown = e => { if (e.key === 'Enter') go(); };
    l.append(i, btn('Save passphrase', go, s.state === 'passphrase'));
    if (s.state === 'offline') c.append(el('p', 'sub', 'Repeater looks for the passphrase in your game folder. If it does not find it, click Game Telemetry Passphrase in the game to copy it, and paste it here.'));
    c.append(l);
  }
  const bs = el('div', 'btns'); if (app.me.local) bs.append(btn('Fly the demo', () => api('POST', 'demo', { on: true }).catch(e => app.toast(e.message)), s.state === 'offline'));
  bs.append(btn('Look around', () => { dismissed = true; welcome(); })); c.append(bs); stage.append(box);
}
app.welcome = welcome;

function pairing() {
  if ($('.welcome.pair')) return;
  $('.welcome')?.remove();
  const box = el('div', 'welcome pair'), c = el('div'), i = el('input', 'inp'), l = el('div', 'line'), b = el('button', 'btn main', 'Pair this device'); box.append(c); b.type = 'button'; i.placeholder = 'Pairing key'; i.autocapitalize = 'none'; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('aria-label', 'Pairing key');
  const go = () => pair(i.value).then(() => /^(display|cockpit)$/.test(hash.get('next')) ? location.replace(`/${hash.get('next')}.html`) : location.reload(), e => app.toast(e.message));
  b.onclick = go; i.onkeydown = e => { if (e.key === 'Enter') go(); };
  l.append(i, b); c.append(el('h1', '', 'Pair this device'), el('p', '', 'On the game computer, open Settings, Other devices, and scan the code there. Or type its pairing key.'), l); stage.append(box);
}
const pair = key => api('POST', 'pair', { key: key.trim() });

function showBar() { $('#bar').hidden = !app.device.bar && !app.editing; $('#b-bar').hidden = !$('#bar').hidden; }
app.showBar = showBar;
$('#b-display').onclick = () => {
  if (!app.me.local) { location.href = '/display.html'; return; } // a phone has one window
  if (!window.open('/display.html', 'repeater-display', 'popup,width=1280,height=720')) app.toast('Your browser blocked the window. Allow pop-ups for this page.');
};
// The cockpit view belongs on a long touch screen. Where the browser may see all screens, it opens there and fills it.
$('#b-cockpit').onclick = async () => {
  if (!app.me.local) { location.href = '/cockpit.html'; return; }
  try { const r = await fetch('/api/panel', { method: 'POST', headers: { 'X-Repeater': '1', 'Content-Type': 'application/json' }, body: '{"on":true}' }); if (r.ok) return; app.toast((await r.json()).error + '. The cockpit opens as a normal window: touching it takes the keyboard from the game.'); } catch { /* the window below */ }
  let where = 'popup,width=1800,height=506';
  try { const s = window.getScreenDetails && screen.isExtended && (await getScreenDetails()).screens.find(s => s.width / s.height > 3); if (s) where = `popup,fullscreen,left=${s.availLeft},top=${s.availTop},width=${s.availWidth},height=${s.availHeight}`; } catch { /* not allowed: a normal window */ }
  if (!window.open('/cockpit.html', 'repeater-cockpit', where)) app.toast('Your browser blocked the window. Allow pop-ups for this page and click again.');
};
$('#b-bar').onclick = () => app.setDevice('bar', true);
$('#b-full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
document.addEventListener('fullscreenchange', () => { $('#b-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });

let lock = null;
async function wake() { try { if (app.device.awake && !document.hidden) lock = await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { /* not allowed here */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { wake(); dirty = true; } });

addEventListener('keydown', e => {
  if (app.editing || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  const ps = app.layout?.pages || [], i = ps.indexOf(app.page);
  if (/^[1-9]$/.test(e.key) && ps[e.key - 1]) app.show(ps[e.key - 1].id);
  else if (e.key === 'ArrowRight' && ps[i + 1]) app.show(ps[i + 1].id);
  else if (e.key === 'ArrowLeft' && ps[i - 1]) app.show(ps[i - 1].id);
});

// ---------------------------------------------------------------- start

async function start() {
  if (hash.has('pair')) {
    const key = hash.get('pair'); history.replaceState(null, '', '/');
    try { await pair(key); } catch (e) { app.toast(e.message); }
  }
  try { app.me = await api('GET', 'me'); }
  catch (e) { if (e.status === 401) return pairing(); app.toast(e.message); setTimeout(start, 3000); return; }
  app.fields = F.buildCatalog(await api('GET', 'schema'));
  const l = await api('GET', 'layout'); app.rev = l.rev; app.layout = clean(l.layout);
  applyLook(); recount(); showBar(); app.show(hash.get('page') || store.get('page'));
  startEditor(app); document.fonts.ready.then(() => { dirty = true; }); await loadActions(); connect(); wake(); requestAnimationFrame(loop);
}
start().catch(e => { console.error(e); app.toast('Repeater could not start: ' + e.message); });
window.repeater = app; // for people who like the console
