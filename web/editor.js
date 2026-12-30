// Laying out pages, choosing what a widget shows, and the settings window.

import * as F from './fields.js';
import { TYPES, el } from './widgets.js';
import { THEMES, COLOR_NAMES, PRESETS, CONTEXTS, defaultLayout } from './defaults.js';
import { api, clean, newId, applyLook, placeAt, rowsOf } from './app.js';
import qrcode from './vendor/qrcode.mjs';

const $ = s => document.querySelector(s);
const COLS = 24;
let app, sel = null, undo = [], redo = [], lastKey = '', lastAt = 0;

// ---------------------------------------------------------------- small pieces

const btn = (text, fn, cls = 'btn') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
function field(label, input) { const l = el('label', 'f'); l.append(el('span', '', label), input); return l; }
function check(label, on, fn) { const l = el('label', 'chk'), i = el('input'); i.type = 'checkbox'; i.checked = !!on; i.onchange = () => fn(i.checked); l.append(i, el('span', '', label)); return l; }
function input(value, fn, o = {}) {
  const i = el('input'); i.type = o.type || 'text'; i.value = value ?? '';
  for (const k of ['min', 'max', 'step', 'placeholder', 'maxLength']) if (o[k] !== undefined) i[k] = o[k];
  i.addEventListener(o.late ? 'change' : 'input', () => {
    if (i.type !== 'number') return fn(i.value);
    if (i.value === '') { if (!i.validity.badInput) fn(undefined); } else fn(Number(i.value));
  });
  return i;
}
function select(value, choices, fn) {
  const s = el('select'); for (const [v, t] of choices) { const o = el('option', '', t); o.value = v; s.append(o); }
  s.value = value; s.onchange = () => fn(s.value); return s;
}
function dialog(title, cls = '') {
  const d = el('dialog', 'dlg ' + cls), h = el('header'), b = el('div'); h.append(el('h2', '', title), btn('Close', () => d.close())); d.append(h, b);
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.showModal(); return { d, b };
}
function confirmBox(title, text, yes, fn) { const { d, b } = dialog(title); b.append(el('p', '', text)); const r = el('div', 'btns'); r.append(btn(yes, () => { d.close(); fn(); }, 'btn main'), btn('Cancel', () => d.close())); b.append(r); }

// ---------------------------------------------------------------- history

const snap = () => JSON.stringify({ l: app.layout, p: app.page.id });
// change records the state before an edit. Edits with the same key within a second count as one.
function change(key, fn) {
  const now = Date.now(), before = snap();
  if (!key || key !== lastKey || now - lastAt > 1000) { undo.push(before); if (undo.length > 100) undo.shift(); }
  redo = []; lastKey = key; lastAt = now; fn(); app.save(); bar();
}
function restore(from, to) {
  if (!from.length) return; to.push(snap()); const s = JSON.parse(from.pop()); lastKey = '';
  app.layout = clean(s.l); applyLook(); app.show(s.p); if (!app.page.widgets.some(w => w.id === sel)) sel = null; app.save(); mark(); side(); bar();
}

// ---------------------------------------------------------------- edit mode

export function startEditor(a) {
  app = a;
  $('#b-edit').onclick = () => setEditing(!app.editing);
  $('#b-settings').onclick = () => settings();
  $('#status').onclick = () => settings('Connection');
  app.onLayout = () => { undo = []; redo = []; sel = null; if (app.editing) side(); };
  app.onPage = () => { sel = null; if (app.editing) side(); };
  const st = $('#stage');
  st.addEventListener('pointerdown', down);
  addEventListener('keydown', keys);
}
function setEditing(on) {
  app.editing = on; sel = null; document.body.classList.toggle('editing', on); $('#b-edit').setAttribute('aria-pressed', on); $('#b-edit').textContent = on ? 'Done' : 'Edit layout';
  $('#side').hidden = !on; app.showBar(); app.welcome(); mark(); if (on) side(); bar();
}
function bar() { const u = $('#e-undo'), r = $('#e-redo'); if (u) { u.disabled = !undo.length; r.disabled = !redo.length; } }
const mark = () => { for (const n of document.querySelectorAll('.w')) n.classList.toggle('sel', n.dataset.id === sel); };
const stacked = () => document.body.classList.contains('stack');
const current = () => app.page.widgets.find(w => w.id === sel);
function choose(id) { if (sel === id) return; sel = id; lastKey = ''; mark(); side(); }

// arrange puts the moved widget where it was dropped and pushes what it covers downwards.
export function arrange(list, m) {
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const done = [m];
  for (const o of list.filter(w => w.id !== m.id).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const n = { ...o }; let c;
    while ((c = done.find(d => hit(n, d)))) n.y = c.y + c.h;
    done.push(n);
  }
  return done;
}
const pos = w => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h });

function down(e) {
  if (!app.editing || e.button) return;
  const n = e.target.closest('.w'); if (!n) return choose(null);
  choose(n.dataset.id); if (document.body.classList.contains('stack')) return;
  e.preventDefault(); $('#stage').focus({ preventScroll: true });
  const w = current(), resize = e.target.classList.contains('rs'), g = $('#grid').getBoundingClientRect(), rows = rowsOf(app.page);
  const cw = g.width / COLS, ch = g.height / rows, orig = app.page.widgets.map(pos), was = pos(w); let now = null;
  const move = ev => {
    const dx = Math.round((ev.clientX - e.clientX) / cw), dy = Math.round((ev.clientY - e.clientY) / ch), m = { ...was };
    if (resize) { m.w = Math.max(2, Math.min(COLS - m.x, was.w + dx)); m.h = Math.max(1, Math.min(60, was.h + dy)); }
    else { m.x = Math.max(0, Math.min(COLS - m.w, was.x + dx)); m.y = Math.max(0, Math.min(rows - 1, was.y + dy)); }
    if (now && now[0].x === m.x && now[0].y === m.y && now[0].w === m.w && now[0].h === m.h) return;
    if (!now && m.x === was.x && m.y === was.y && m.w === was.w && m.h === was.h) return;
    now = arrange(orig, m); app.node(w.id)?.classList.add('drag');
    for (const p of now) { const t = app.node(p.id); if (t) placeAt(t, p); }
    $('#grid').style.setProperty('--rows', Math.max(rows, ...now.map(p => p.y + p.h)));
  };
  const up = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); app.node(w.id)?.classList.remove('drag');
    if (!now) return;
    if (ev.type === 'pointercancel') now = orig; else change('', () => apply(now));
    for (const p of now) { const t = app.node(p.id); if (t) placeAt(t, p); } app.fitRows();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
function apply(list) { for (const p of list) Object.assign(app.page.widgets.find(w => w.id === p.id), p); app.fitRows(); }
function nudge(dx, dy, size) {
  const w = current(), m = pos(w);
  if (size) { m.w = Math.max(2, Math.min(COLS - m.x, m.w + dx)); m.h = Math.max(1, m.h + dy); } else { m.x = Math.max(0, Math.min(COLS - m.w, m.x + dx)); m.y = Math.max(0, m.y + dy); }
  change('nudge' + sel, () => apply(arrange(app.page.widgets.map(pos), m))); for (const x of app.page.widgets) placeAt(app.node(x.id), x);
}
function keys(e) {
  if (!app.editing || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? restore(redo, undo) : restore(undo, redo); }
  else if (mod && k === 'y') { e.preventDefault(); restore(redo, undo); }
  else if (k === 'escape') sel ? choose(null) : setEditing(false);
  else if (sel && d) { e.preventDefault(); nudge(...d, e.shiftKey); }
  else if (sel && (k === 'delete' || k === 'backspace')) { e.preventDefault(); removeWidget(); }
  else if (sel && mod && k === 'd') { e.preventDefault(); copyWidget(); }
}
function freeSpot(w, h) {
  const list = app.page.widgets, rows = rowsOf(app.page);
  for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= COLS; x++) if (!list.some(o => x < o.x + o.w && o.x < x + w && y < o.y + o.h && o.y < y + h)) return { x, y, w, h };
  return null;
}
function addWidget(type, title, w, h, opts, more) {
  if (app.page.widgets.length >= 80) return app.toast('A page holds 80 widgets at most');
  const s = freeSpot(w, h) || freeSpot(Math.ceil(w * .7), Math.ceil(h * .7)) || { x: 0, y: Math.max(0, ...app.page.widgets.map(o => o.y + o.h)), w, h };
  const n = { id: newId(), type, title, ...s, opts: structuredClone(opts), ...more };
  change('', () => app.page.widgets.push(n)); app.show(app.page.id); sel = n.id; mark(); side(); app.node(n.id)?.scrollIntoView({ block: 'nearest' });
}
const copyWidget = () => { const w = current(), { id, x, y, ...rest } = w; addWidget(w.type, w.title, w.w, w.h, w.opts, { ...(rest.plain && { plain: true }), ...(rest.scale && { scale: rest.scale }), ...(rest.accent && { accent: rest.accent }) }); };
const removeWidget = () => { change('', () => { app.page.widgets = app.page.widgets.filter(w => w.id !== sel); }); sel = null; app.show(app.page.id); side(); };

// ---------------------------------------------------------------- the side panel

function side() {
  const s = $('#side'); s.replaceChildren(); const top = el('div', 'btns'), u = btn('Undo', () => restore(undo, redo)), r = btn('Redo', () => restore(redo, undo)); u.id = 'e-undo'; r.id = 'e-redo';
  top.append(btn('Add widget', addDialog, 'btn main'), u, r); s.append(top); const w = current(); w ? widgetSide(s, w) : pageSide(s); bar();
}
function pageSide(s) {
  const p = app.page, ps = app.layout.pages, i = ps.indexOf(p);
  s.append(el('h2', '', 'Page'), el('p', 'sub', stacked() ? 'Tap a widget to change it. To move widgets, use a wider screen.' : 'Click a widget to change it. Drag to move it, pull its corner to resize it.'));
  s.append(field('Name', input(p.name, v => change('pname', () => { p.name = v.slice(0, 40) || 'Page'; app.tabs(); }), { maxLength: 40 })));
  s.append(field('Rows that fit the screen', input(p.rows, v => { if (v >= 4 && v <= 60) change('prows', () => { p.rows = Math.round(v); app.fitRows(); }); }, { type: 'number', min: 4, max: 60, step: 1 })));
  s.append(el('h3', '', 'Show this page by itself when'));
  for (const [k, t] of Object.entries(CONTEXTS)) s.append(check(t, p.when.includes(k), on => change('', () => {
    if (on) for (const o of ps) o.when = o.when.filter(x => x !== k); // one page per situation
    p.when = on ? [...p.when, k] : p.when.filter(x => x !== k);
  })));
  const b = el('div', 'btns');
  b.append(btn('New page', () => { const n = { id: newId(), name: 'New page', rows: 14, when: [], widgets: [] }; change('', () => ps.splice(i + 1, 0, n)); app.show(n.id); side(); }));
  b.append(btn('Copy page', () => { const n = structuredClone(p); n.id = newId(); n.name = (p.name + ' copy').slice(0, 40); n.when = []; for (const w of n.widgets) w.id = newId(); change('', () => ps.splice(i + 1, 0, n)); app.show(n.id); side(); }));
  const go = d => () => { change('', () => { ps.splice(i, 1); ps.splice(i + d, 0, p); }); app.tabs(); side(); };
  const l = btn('Move left', go(-1)), r = btn('Move right', go(1)); l.disabled = i === 0; r.disabled = i === ps.length - 1; b.append(l, r);
  b.append(btn('Open in its own window', () => window.open('/#page=' + encodeURIComponent(p.id), '_blank', 'popup,width=1280,height=720')));
  const del = btn('Delete page', () => { change('', () => ps.splice(i, 1)); app.show(ps[Math.max(0, i - 1)].id); side(); }, 'btn danger'); del.disabled = ps.length < 2; b.append(del);
  s.append(el('h3', '', 'Pages'), b);
}
function widgetSide(s, w) {
  const t = TYPES[w.type], upd = (key, fn) => change(key + w.id, () => { fn(); app.redraw(w.id); });
  s.append(el('h2', '', t?.name || w.type), el('p', 'sub', stacked() ? 'To move or resize it, use a wider screen.' : 'Arrow keys move it, Shift and arrows resize it.'));
  s.append(field('Title (empty: none)', input(w.title, v => upd('title', () => { w.title = v.slice(0, 80); }), { maxLength: 80 })));
  for (const o of t?.opts || []) s.append(option(w, o, upd));
  s.append(el('h3', '', 'Look'));
  const sc = input(w.scale || 1, v => upd('scale', () => { const n = Number(v); if (n === 1) delete w.scale; else w.scale = n; }), { type: 'range' }); sc.min = .6; sc.max = 1.6; sc.step = .05; sc.value = w.scale || 1; s.append(field('Text size', sc));
  s.append(check('Panel behind it', !w.plain, on => upd('', () => { if (on) delete w.plain; else w.plain = true; })));
  const c = input(w.accent || app.colors.accent, v => upd('accent', () => { w.accent = v; }), { type: 'color' }), line = el('div', 'btns'); line.append(c, btn('Use the theme colour', () => { upd('', () => { delete w.accent; }); side(); }));
  s.append(field('Bar and dial colour', c), line);
  const b = el('div', 'btns'); b.append(btn('Make a copy', copyWidget), btn('Remove', removeWidget, 'btn danger')); s.append(el('h3', '', 'Widget'), b);
}
function option(w, o, upd) {
  const v = w.opts[o.key], set = x => upd(o.key, () => { if (x === undefined || x === '') delete w.opts[o.key]; else w.opts[o.key] = x; });
  switch (o.type) {
    case 'text': return field(o.label, input(v, set, { maxLength: 200 }));
    case 'area': { const a = el('textarea'); a.value = v || ''; a.maxLength = 4000; a.oninput = () => set(a.value); return field(o.label, a); }
    case 'number': return field(o.label, input(v, x => { if (x === undefined || (o.min === undefined || x >= o.min) && (o.max === undefined || x <= o.max)) set(x); }, { type: 'number', min: o.min, max: o.max, step: o.step ?? 'any' }));
    case 'bool': return check(o.label, v ?? o.def, x => set(x));
    case 'select': return field(o.label, select(v ?? o.def, o.choices, x => set(typeof o.choices[0][0] === 'number' ? Number(x) : x)));
    case 'unit': {
      const ids = w.opts.field ? [w.opts.field] : w.opts.fields || [], fd = ids.length === 1 ? app.field(ids[0]) : null;
      if (!fd?.dim) return el('span');
      return field(o.label, select(v || '', [['', `As in Settings (${F.unitOf(fd, app.units)})`], ...Object.keys(F.DIMS[fd.dim].units).map(u => [u, u])], x => { set(x || undefined); }));
    }
    case 'field': {
      const b = btn(app.field(v)?.name || 'Choose a field', () => pickField(id => { const auto = !w.title || w.title === app.field(v)?.name || w.title === TYPES[w.type].name; upd('', () => { w.opts.field = id; delete w.opts.unit; if (auto && w.title) w.title = app.field(id).name; }); side(); }, { value: v })); b.style.width = '100%'; return field(o.label, b);
    }
    case 'fields': return items(w, o, upd, v || [], id => app.field(id)?.name || id, () => pickField(id => { upd('', () => { w.opts[o.key] = [...(w.opts[o.key] || []), id]; }); }, { many: true, numeric: o.numeric || w.type === 'bars', has: () => w.opts[o.key] || [], done: side, drop: id => upd('', () => { w.opts[o.key] = w.opts[o.key].filter(x => x !== id); }) }), 'Add fields');
    case 'buttons': return items(w, o, upd, v || [], b => b.label || F.actionLabel(b.action), () => pickAction(a => { upd('', () => { w.opts.buttons = [...(w.opts.buttons || []), { action: a }]; }); }, side), 'Add buttons', (b, i) => editButton(w, i, upd));
  }
  return el('span');
}
function items(w, o, upd, list, name, add, addText, edit) {
  const box = el('div', 'f'); box.append(el('span', '', o.label)); const ul = el('ul', 'items');
  list.forEach((x, i) => {
    const li = el('li'), n = name(x), mv = d => () => { upd('', () => { const l = [...w.opts[o.key]]; l.splice(i, 1); l.splice(i + d, 0, x); w.opts[o.key] = l; }); side(); }; li.append(el('span', '', n));
    if (edit) li.append(btn('Edit', () => edit(x, i), 'ic'));
    const u = btn('Up', mv(-1), 'ic'), d = btn('Down', mv(1), 'ic'), r = btn('Remove', () => { upd('', () => { w.opts[o.key] = w.opts[o.key].filter((_, k) => k !== i); }); side(); }, 'ic');
    u.disabled = !i; d.disabled = i === list.length - 1; for (const [b, t] of [[u, 'Move up'], [d, 'Move down'], [r, 'Remove']]) b.setAttribute('aria-label', `${t}: ${n}`); li.append(u, d, r); ul.append(li);
  });
  box.append(ul, btn(addText, add)); return box;
}
function editButton(w, i, upd) {
  const { b, d } = dialog('Button'), x = () => w.opts.buttons[i], set = (k, v) => upd('btn' + k, () => { const l = structuredClone(w.opts.buttons); if (v === undefined || v === '') delete l[i][k]; else l[i][k] = v; w.opts.buttons = l; });
  d.addEventListener('close', side); b.append(el('p', 'sub', `Sends ${x().action} once per press.`));
  b.append(field('Label', input(x().label, v => set('label', v.slice(0, 40)), { placeholder: F.actionLabel(x().action), maxLength: 40 })));
  if (app.holdable.has(x().action)) b.append(field('Hold for (seconds, empty: a tap)', input(x().hold ? x().hold / 1000 : undefined, v => { if (v === undefined || v > 0 && v <= 10) set('hold', v && Math.round(v * 1000)); }, { type: 'number', min: .1, max: 10, step: .1 })));
  const line = el('div', 'btns'), show = btn(x().lit ? app.field(x().lit)?.name || x().lit : 'Never', () => pickField(id => { set('lit', id); set('is', undefined); d.close(); editButton(w, i, upd); }, { value: x().lit })); line.append(show); if (x().lit) line.append(btn('Never light up', () => { set('lit', undefined); set('is', undefined); d.close(); editButton(w, i, upd); }));
  const f = el('div', 'f'); f.append(el('span', '', 'Lights up with'), line); b.append(f); const vals = app.field(x().lit)?.values;
  if (vals) b.append(field('Only when it is', select(x().is || '', [['', 'Any active state'], ...vals.map(v => [v, F.humanize(v)])], v => set('is', v || undefined))));
}

// ---------------------------------------------------------------- pickers

function addDialog() {
  const { d, b } = dialog('Add widget');
  for (const [g, list] of Object.entries(PRESETS)) {
    b.append(el('h3', '', g)); const c = el('div', 'pick cards');
    for (const [name, type, w, h, opts, desc] of list) { const k = btn('', () => { d.close(); addWidget(type, name, w, h, opts); }, ''); k.append(el('b', '', name), el('small', '', desc)); c.append(k); } b.append(c);
  }
}
const NUMERIC = new Set(['num', 'ratio', 'gauge', 'count', 'money', 'duration', 'level']);
function pickField(fn, o = {}) {
  const { d, b } = dialog(o.many ? 'Choose fields' : 'Choose a field'), sr = el('div', 'search'), q = el('input', 'inp'), list = el('div'); q.type = 'search'; q.placeholder = 'Search all fields'; q.setAttribute('aria-label', 'Search all fields'); sr.append(q); b.append(sr, list);
  if (o.done) d.addEventListener('close', o.done); let live = [];
  const val = fd => { const [t, u] = F.text(fd, app.frame ? fd.get(app.frame) : undefined, app.units, { hide: app.device.hide }); return t + (u ? ' ' + u : ''); };
  const draw = () => {
    list.replaceChildren(); live = []; const s = q.value.trim().toLowerCase(); let n = 0;
    for (const g of F.GROUPS) {
      const m = [...app.fields.values()].filter(f => f.group === g && (!o.numeric || NUMERIC.has(f.kind)) && (!s || `${f.name} ${f.label} ${f.id} ${f.doc}`.toLowerCase().includes(s))); if (!m.length) continue; n += m.length;
      list.append(el('h3', '', g)); const c = el('div', 'pick');
      for (const f of m) {
        const k = el('button'), e = el('em', '', val(f)); k.type = 'button'; k.append(el('b', '', f.name), e, el('small', '', f.doc || f.id)); k.title = f.id; live.push([e, f]);
        if (o.many) { const on = () => o.has().includes(f.id); k.setAttribute('aria-pressed', on()); k.onclick = () => { on() ? o.drop(f.id) : fn(f.id); k.setAttribute('aria-pressed', on()); }; }
        else { k.setAttribute('aria-pressed', o.value === f.id); k.onclick = () => { d.close(); fn(f.id); }; } c.append(k);
      } list.append(c);
    }
    if (!n) list.append(el('p', 'hint', 'No field matches.'));
  };
  q.oninput = draw; draw(); q.focus(); const t = setInterval(() => { for (const [e, f] of live) { const v = val(f); if (e.textContent !== v) e.textContent = v; } }, 500); d.addEventListener('close', () => clearInterval(t));
}
function pickAction(fn, done) {
  const { d, b } = dialog('Choose buttons'), sr = el('div', 'search'), q = el('input', 'inp'), list = el('div'); q.type = 'search'; q.placeholder = 'Search all actions'; q.setAttribute('aria-label', 'Search all actions'); sr.append(q); b.append(sr, list); d.addEventListener('close', done);
  const draw = () => {
    list.replaceChildren(); const s = q.value.trim().toLowerCase(), by = new Map();
    for (const a of app.known) { const g = F.CATEGORY[a.category] || F.humanize(a.category), l = F.actionLabel(a.name); if (s && !`${l} ${a.name} ${g}`.toLowerCase().includes(s)) continue; if (!by.has(g)) by.set(g, []); by.get(g).push([l, a]); }
    for (const [g, m] of by) { list.append(el('h3', '', g)); const c = el('div', 'pick cards'); for (const [l, a] of m) { const k = el('button'); k.type = 'button'; k.append(el('b', '', l), el('small', '', a.name + (F.GUARDED.has(a.name) ? ', long press' : a.holdable ? ', can be held' : ''))); k.onclick = () => { fn(a.name); k.setAttribute('aria-pressed', true); app.toast('Added ' + l); }; c.append(k); } list.append(c); }
    if (!by.size) list.append(el('p', 'hint', 'No action matches.'));
  }; q.oninput = draw; draw(); q.focus();
}

// ---------------------------------------------------------------- settings

function settings(first = 'Look') {
  const { d, b } = dialog('Settings', 'split'), nav = el('nav'), sec = el('section'); b.append(nav, sec); let cur = first, setup = null;
  const parts = { Look: look, Units: units, Alerts: alertsPart, 'This screen': screen, ...(app.me.local ? { Connection: conn, 'Other devices': others } : {}), 'Layout file': file, About: about };
  if (!parts[cur]) cur = 'Look';
  const go = async n => {
    cur = n; for (const x of nav.children) x.setAttribute('aria-current', x.textContent === n);
    if (app.me.local && (n === 'Connection' || n === 'Other devices')) { try { setup = await api('GET', 'setup'); } catch (e) { app.toast(e.message); return; } if (cur !== n) return; }
    sec.replaceChildren(); await parts[n](sec);
  };
  const again = () => go(cur), put = async (body, msg) => { try { setup = await api('PUT', 'setup', body); if (msg) app.toast(msg); return true; } catch (e) { app.toast(e.message); return false; } };
  for (const n of Object.keys(parts)) nav.append(btn(n, () => go(n), '')); go(cur);
  app.onStatus = () => { const s = $('#set-status'); if (s) s.textContent = app.status.message; }; d.addEventListener('close', () => { app.onStatus = null; if (app.editing) side(); });
  const lay = (k, fn) => change(k, () => { fn(); applyLook(); });

  function look(s) {
    s.append(el('h3', '', 'Style'), field('Panels and instruments', select(app.layout.style, [['holo', 'Hologram: glass, cut corners, glow'], ['plain', 'Plain: flat panels, cockpit typeface']], v => { lay('', () => { app.layout.style = v; }); app.show(app.page.id); })), el('h3', '', 'Colours')); const t = el('div', 'themes');
    for (const [k, x] of Object.entries(THEMES)) { const o = btn(x.name, () => { lay('', () => { app.layout.theme = { base: k, over: {} }; }); again(); }, ''); o.style.background = x.panel; o.style.color = x.text; o.setAttribute('aria-pressed', app.layout.theme.base === k); const br = el('br'); o.append(br); for (const c of ['accent', 'good', 'warn', 'bad']) { const i = el('i'); i.style.background = x[c]; o.append(i); } t.append(o); }
    s.append(t, el('h3', '', 'Change single colours')); const sw = el('div', 'swatches');
    for (const [k, n] of Object.entries(COLOR_NAMES)) sw.append(field(n, input(app.colors[k], v => lay('col' + k, () => { app.layout.theme.over[k] = v; }), { type: 'color' }))); s.append(sw);
    const r = el('div', 'btns'); r.style.marginTop = '12px'; r.append(btn('Back to the original colours', () => { lay('', () => { app.layout.theme.over = {}; }); again(); })); s.append(r, el('h3', '', 'Size'));
    const rng = (l, v, a, z, st, fn) => { const i = input(v, x => fn(Number(x)), { type: 'range' }); i.min = a; i.max = z; i.step = st; i.value = v; s.append(field(l, i)); };
    rng('Text size', app.layout.textScale, .7, 1.6, .05, v => lay('ts', () => { app.layout.textScale = v; })); rng('Space between widgets', app.layout.gap, 0, 16, 1, v => lay('gap', () => { app.layout.gap = v; }));
  }
  function units(s) { s.append(el('h3', '', 'Units'), el('p', 'sub', 'Large distances switch to km, Mm and Gm like the game does. A widget can use its own unit.')); for (const [k, x] of Object.entries(F.DIMS)) s.append(field(x.label, select(app.layout.units[k] || x.def, Object.keys(x.units).map(u => [u, u]), v => lay('', () => { app.layout.units[k] = v; })))); }
  function alertsPart(s) {
    s.append(el('h3', '', 'Alerts'), el('p', 'sub', 'A bar across the top while something is true. Alerts only show and sound; they never send anything to the game.'));
    app.layout.alerts.forEach((a, i) => { const r = el('div', 'alert-row'), c = el('input'); c.type = 'checkbox'; c.checked = a.on; c.setAttribute('aria-label', 'On: ' + a.text); c.onchange = () => change('', () => { a.on = c.checked; }); const n = el('div', '', a.text || 'Alert'); n.append(el('small', '', describe(a))); r.append(c, n, btn('Edit', () => editAlert(a), 'ic'), btn('Remove', () => { change('', () => app.layout.alerts.splice(i, 1)); again(); }, 'ic')); s.append(r); });
    const l = el('div', 'btns'); l.style.marginTop = '12px'; l.append(btn('New alert', () => pickField(id => { const fd = app.field(id), n = NUMERIC.has(fd.kind), a = { id: newId(), on: true, field: id, op: n ? 'below' : 'is', value: n ? 0 : fd.kind === 'ann' ? 'MAJOR' : fd.values?.[1] || 'ON', text: fd.name, level: 'warn', sound: false, full: false }; change('', () => app.layout.alerts.push(a)); again(); editAlert(a); }), 'btn main'), btn('Test the sound', () => app.beep('bad'))); s.append(l);
  }
  const describe = a => { const f = app.field(a.field); return `${f?.name || a.field} ${{ below: 'is below', above: 'is above', is: 'is', isnot: 'is not' }[a.op]} ${typeof a.value === 'number' ? a.value + ' ' + (f?.kind === 'duration' ? 'seconds' : f ? F.unitOf(f, app.units) : '') : { MINOR: 'on caution', MAJOR: 'on warning' }[a.value] || F.humanize(a.value).toLowerCase()}`; };
  function editAlert(a) {
    const { b, d } = dialog('Alert'), f = app.field(a.field), n = f && NUMERIC.has(f.kind), set = (k, v) => change('al' + k + a.id, () => { a[k] = v; }); d.addEventListener('close', again);
    b.append(el('p', 'sub', f?.name || a.field), field('Message', input(a.text, v => set('text', v), { maxLength: 120 })), field('When it', select(a.op, n ? [['below', 'is below'], ['above', 'is above']] : [['is', 'is'], ['isnot', 'is not']], v => set('op', v))));
    if (n) b.append(field(`Value${F.unitOf(f, app.units) ? ' in ' + F.unitOf(f, app.units) : f.kind === 'duration' ? ' in seconds' : ''}`, input(a.value, v => { if (v !== undefined) set('value', v); }, { type: 'number', step: 'any' })));
    else if (f?.kind === 'text') b.append(field('Text', input(a.value, v => set('value', v), { maxLength: 80 })));
    else { const v = f?.kind === 'ann' ? [['NOMINAL', 'Normal'], ['MINOR', 'Caution'], ['MAJOR', 'Warning'], ['OFF', 'Off']] : f?.kind === 'bool' ? [['ON', f.on || 'On'], ['OFF', f.off || 'Off']] : f?.kind === 'avail' ? [['ON', 'On'], ['OFF', 'Off'], ['UNAVAILABLE', 'Not available']] : (f?.values || []).map(x => [x, f.words?.[x] || F.humanize(x)]); b.append(field('State', select(a.value, v, x => set('value', x)))); }
    b.append(field('Importance', select(a.level, [['warn', 'Caution'], ['bad', 'Warning']], v => set('level', v))), check('Play a sound', a.sound, v => set('sound', v)), check('Take over the whole passive display', a.full, v => set('full', v)));
  }
  function screen(s) {
    s.append(el('h3', '', 'This screen'), el('p', 'sub', 'These apply only to this browser. Pages, colours and alerts are shared by all your screens.')); const D = app.device, c = (t, k) => s.append(check(t, D[k], v => app.setDevice(k, v)));
    c('Change pages by itself with what you do in the game', 'auto'); c('Play alert sounds', 'sound'); c('Hide your name and balance', 'hide'); c('Show the bar at the top', 'bar'); c('Keep the screen on', 'awake');
    const i = input(D.dim, v => app.setDevice('dim', Number(v)), { type: 'range' }); i.min = 15; i.max = 100; i.step = 5; i.value = D.dim; s.append(field('Brightness', i), field('Updates per second', select(D.hz, [[30, 'All (about 20)'], [10, '10'], [5, '5, for slow tablets'], [2, '2']], v => app.setDevice('hz', Number(v)))), el('p', 'sub', 'Keys: 1 to 9 open a page, left and right change pages.'));
  }
  function conn(s) {
    s.append(el('h3', '', 'Connection')); const st = el('p', '', app.status.message); st.id = 'set-status'; s.append(st); if (app.status.source && app.status.state !== 'offline') s.append(el('p', 'sub', `Using ${app.status.addr}${app.status.source === 'demo' ? '' : ', passphrase from: ' + app.status.source}.`));
    if (app.status.unknown?.length) s.append(el('p', 'sub', `The game sends ${app.status.unknown.length} fields this version does not know: ${app.status.unknown.join(', ')}. The README explains how to add newer schema files.`));
    const l = el('div', 'btns'); l.append(btn('Connect again', () => api('POST', 'reconnect').catch(e => app.toast(e.message))), btn(app.status.demo ? 'Stop the demo' : 'Fly the demo', async () => { try { await api('POST', 'demo', { on: !app.status.demo }); d.close(); } catch (e) { app.toast(e.message); } })); s.append(l);
    const line = (label, value, ph, save, type) => { const i = input(value, () => {}, { placeholder: ph, type }); i.autocomplete = 'off'; const w = el('div', 'line'); i.className = 'inp'; w.append(i, btn('Save', () => save(i.value))); const f = el('div', 'f'); i.setAttribute('aria-label', label); f.append(el('span', '', label), w); s.append(f); };
    line('Game Telemetry Passphrase', '', setup.hasPassphrase ? 'Saved. Paste a new one to replace it.' : 'Empty: looked up in the game folder', async v => { if (await put({ passphrase: v }, v ? 'Passphrase saved' : 'Passphrase cleared')) again(); }, 'password');
    line('Game folder', setup.gameFolder, 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE', async v => { if (await put({ gameFolder: v }, 'Game folder saved')) again(); }); s.append(el('p', 'sub', setup.foundFolders?.length ? 'Found: ' + setup.foundFolders.join(', ') : 'No game folder found by itself. Only needed to look up the passphrase.'));
    line('Game address', setup.addr, '127.0.0.1:2942', async v => { if (await put({ addr: v }, 'Address saved')) again(); });
    s.append(check('Open the dashboard when Repeater starts', setup.openOnStart, v => put({ openOnStart: v })), check('Open the passive display when Repeater starts', setup.openDisplay, v => put({ openDisplay: v })), check('Open the cockpit view when Repeater starts', setup.openCockpit, v => put({ openCockpit: v }))); s.append(el('h3', '', 'Switching telemetry on with user.cfg')); const pre = el('pre'), code = el('code', '', 'server.game.telemetry.enabled = 1\nserver.game.telemetry.trigger.actions.enabled = 1\nserver.game.telemetry.debug.displayinfo = 1'); pre.append(code); s.append(pre);
  }
  function others(s) {
    let target = 'display.html', chosen = '';
    s.append(el('h3', '', 'Phones and tablets'), el('p', '', 'Show the dashboard on other devices in your home network. Each one must be paired. The connection is not encrypted, so use this only on a network you trust. Windows may ask to allow Repeater through the firewall; allow private networks only.'));
    s.append(check('Let paired devices in my network connect', setup.lan, async v => { await put({ lan: v }); again(); })); if (!setup.lan) return;
    s.append(check('Paired devices may press buttons', setup.lanActions, v => put({ lanActions: v }))); const urls = setup.pairUrls || []; if (!urls.length) { s.append(el('p', '', 'This computer has no private network address right now.')); return; }
    const box = el('div'); const show = v => { chosen = v; const u = v.replace('/#pair=', `/${target}#pair=`); box.replaceChildren(); const q = qrcode(0, 'M'); q.addData(u); q.make(); const n = q.getModuleCount(), c = el('canvas', 'qr'); c.width = c.height = n; const x = c.getContext('2d'); x.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect(k, r, 1, 1); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Pairing code'); const p = el('p', 'sub', 'Scan with the device, or open '), [base, key] = u.split('#pair='); p.append(el('code', '', base), ' and type ', el('code', '', key)); box.append(c, p); };
    s.append(field('The code opens', select(target, [['display.html', 'The passive display'], ['cockpit.html', 'The cockpit view'], ['', 'The dashboard with buttons']], v => { target = v; show(chosen); })));
    if (urls.length > 1) s.append(field('Network address (the first is usually right)', select(urls[0], urls.map(u => [u, new URL(u).hostname]), show))); s.append(box); show(urls[0]); s.append(el('p', 'sub', 'The phone must be in the same network, so use Wi-Fi and not mobile data. If the page does not load, allow Repeater for private networks in the Windows firewall. Set the phone to stay awake; it cannot be kept on from here.')); s.append(el('p', 'sub', `${setup.devices} paired.`)); const r = el('div', 'btns'); r.append(btn('Unpair all devices', async () => { try { setup = await api('POST', 'unpair'); app.toast('All devices unpaired'); again(); } catch (e) { app.toast(e.message); } }, 'btn danger')); s.append(r);
  }
  function file(s) {
    s.append(el('h3', '', 'Layout file'), el('p', '', 'Pages, colours, units and alerts in one file, to keep or to share. It holds no passphrase and no game data.')); const l = el('div', 'btns');
    l.append(btn('Save to a file', () => { const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(app.layout, null, 1)], { type: 'application/json' })); a.download = 'repeater-layout.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }));
    const f = el('input'); f.type = 'file'; f.accept = '.json,application/json'; f.hidden = true; f.onchange = async () => { try { if (f.files[0].size > 2e6) throw new Error('That file is too large'); const j = JSON.parse(await f.files[0].text()); if (!Array.isArray(j?.pages)) throw new Error('That is not a Repeater layout'); change('', () => { app.layout = clean(j); }); applyLook(); app.show(); app.toast('Layout loaded'); d.close(); } catch (e) { app.toast(e instanceof SyntaxError ? 'That is not a Repeater layout' : e.message); } };
    l.append(btn('Load a file', () => f.click()), f, btn('Back to the starting layout', () => confirmBox('Back to the starting layout?', 'Your pages, colours and alerts are replaced. You can undo this in Edit layout until you close the page.', 'Replace my layout', () => { change('', () => { app.layout = clean(defaultLayout()); }); applyLook(); app.show(); d.close(); }), 'btn danger')); s.append(l);
  }
  function about(s) {
    s.append(el('h3', '', 'Repeater ' + app.me.version), el('p', '', 'An unofficial second screen for Star Citizen. It is independent, and neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games.'), el('p', '', 'It reads the telemetry the game offers on your computer and keeps it there: no account, no server, no statistics. A button sends one action when you press it. Nothing is sent by itself.'), el('p', '', `This schema has ${[...app.fields.values()].filter(f => !f.id.startsWith('x.')).length} fields. ${app.live.size ? `The game accepts ${app.live.size} actions right now.` : ''}`), el('p', 'sub', 'Telemetry schema: Star Citizen SDK 5.0.4 by Cloud Imperium Games. Typefaces: Oxanium, Titillium Web and B612. QR codes: qrcode-generator by Kazuhiko Arase.'));
  }
}
