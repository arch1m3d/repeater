// The cockpit view, for a long touch screen: systems on the left, the passive display in the middle,
// buttons on the right. The scenes and the link to the game come from display.js.

import * as F from './fields.js';
import * as D from './display.js';
import { icon } from './icons.js';
import * as T from './touch.js';

const $ = s => document.querySelector(s), VS = 'vehicle.state.', FI = VS + 'flight.instruments.', DB = 'game.debug.';
const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
const put = (n, s) => { if (n.textContent !== s) n.textContent = s; };
const flag = (n, k, v) => { if (v) { if (n.dataset[k] !== v) n.dataset[k] = v; } else if (k in n.dataset) delete n.dataset[k]; };
const css = (n, k, v) => { if (n['_' + k] !== v) { n['_' + k] = v; n.style.setProperty(k, v); } };
const words = ([t, u]) => u ? t + (u === '%' || u === '°' ? u : ' ' + u) : t;

// ---------------------------------------------------------------- the buttons. Five across, four down. Each is one action of the game.

const OP = 'actor.state.operator_mode', mode = (is, w) => ({ lit: OP, is, name: w });
const X = { // what the game's own names do not tell
  v_master_mode_cycle: { name: 'SCM / NAV', state: VS + 'master_mode.mode', busy: VS + 'master_mode.spooled' }, v_master_mode_set_nav: { lit: VS + 'master_mode.mode', is: 'NAVIGATION' }, v_master_mode_set_scm: { lit: VS + 'master_mode.mode', is: 'SCM' },
  v_toggle_qdrive_engagement: { name: 'Jump', lit: VS + 'quantum_travel.state', is: 'TRAVELING', fill: VS + 'quantum_travel.spool_ratio' },
  v_set_flight_mode: mode('FLIGHT', 'Flight mode'), v_set_guns_mode: mode('COMBAT', 'Guns mode'), v_set_quantum_mode: mode('QUANTUM_NAVIGATION', 'Quantum mode'), v_set_scan_mode: mode('SCANNING', 'Scan mode'), v_set_mining_mode: mode('MINING', 'Mining mode'), v_set_salvage_mode: mode('SALVAGE', 'Salvage mode'), v_set_refuel_mode: mode('REFUEL', 'Refuel mode'),
  v_scanning_trigger_scan: { hold: 1500 }, v_invoke_ping: { hold: 1500 }, v_atc_request: { name: 'Landing' }, v_atc_loading_area_request: { name: 'Loading area' }, v_toggle_docking_request: { name: 'Docking' },
  v_power_toggle_shields: { name: 'Shields' }, v_power_toggle_thrusters: { name: 'Engines' }, v_power_toggle_weapons: { name: 'Weapons' }, v_enter_remote_turret_1: { name: 'Turret 1' }, v_enter_remote_turret_2: { name: 'Turret 2' }, v_enter_remote_turret_3: { name: 'Turret 3' },
};
const DECKS = [
  { id: 'flight', name: 'Flight', when: ['pilot', 'crew'], keys: 'v_master_mode_cycle v_toggle_qdrive_engagement v_toggle_landing_system v_vtol_toggle v_lights v_atc_request v_flightready v_atc_loading_area_request v_toggle_docking_request v_light_amplification_toggle v_ifcs_vector_decoupling_toggle v_ifcs_toggle_esp v_ifcs_toggle_gforce_safety v_ifcs_throttle_swap_mode v_ifcs_proximity_assist_toggle v_ifcs_speed_limiter_toggle v_ifcs_speed_limiter_down v_ifcs_speed_limiter_up v_ifcs_gravity_compensation_toggle v_ifcs_reset_gmeter_max' },
  { id: 'combat', name: 'Combat', when: ['combat', 'missile', 'turret'], keys: 'v_set_guns_mode v_set_flight_mode v_set_scan_mode v_master_mode_cycle v_invoke_ping v_power_toggle_shields v_power_toggle_weapons v_power_toggle_thrusters v_ifcs_vector_decoupling_toggle v_ifcs_toggle_gforce_safety v_weapon_gimbals_state_toggle v_weapon_staggered_fire_toggle v_weapon_pip_combination_type_toggle v_weapon_pip_toggle_lead_lag v_weapon_pip_prec_line_toggle v_enter_remote_turret_1 v_enter_remote_turret_2 v_enter_remote_turret_3 v_target_hail v_weapon_ui_scale_toggle' },
  { id: 'travel', name: 'Travel', when: ['quantum'], keys: 'v_set_quantum_mode v_toggle_qdrive_engagement v_master_mode_set_nav v_master_mode_set_scm v_starmap v_set_flight_mode v_set_scan_mode v_invoke_ping v_scanning_trigger_scan mobiglas v_atc_request v_atc_loading_area_request v_toggle_docking_request v_toggle_landing_system v_lights v_inc_scan_focus_level v_dec_scan_focus_level v_target_hail v_vtol_toggle v_ifcs_throttle_swap_mode' },
  { id: 'ship', name: 'Ship', when: [], keys: 'v_flightready v_power_toggle v_toggle_all_doors v_toggle_all_doorlocks v_toggle_all_portlocks v_power_toggle_shields v_power_toggle_weapons v_power_toggle_thrusters v_transform_cycle v_lights v_ifcs_core_toggle v_ifcs_stability_toggle v_ifcs_wind_compensation_toggle v_ifcs_command_toggle v_light_amplification_toggle v_open_all_doors v_close_all_doors v_eject v_emergency_exit v_self_destruct' },
  { id: 'work', name: 'Work', when: ['mining', 'salvage', 'scanning', 'refuel'], keys: 'v_set_mining_mode v_set_salvage_mode v_set_scan_mode v_set_refuel_mode v_set_flight_mode v_toggle_mining_laser_type v_mining_use_consumable1 v_mining_use_consumable2 v_mining_use_consumable3 v_jettison_volatile_cargo v_salvage_focus_all_heads v_salvage_focus_left v_salvage_focus_right v_salvage_focus_fracture v_salvage_focus_disintegrate v_salvage_increase_beam_spacing v_salvage_decrease_beam_spacing v_salvage_toggle_gimbal_mode v_scanning_trigger_scan v_invoke_ping' },
  { id: 'you', name: 'You', when: ['foot', 'eva'], keys: 'mobiglas v_starmap pc_pit_inventory toggleEquipHelmet toggle_flashlight visor_wipe foip_cyclechannel headtrack_enabled headtrack_recenter_device emote_wave emote_salute emote_agree emote_disagree emote_point emote_come emote_wait emote_cheer emote_laugh emote_dance emote_sit' },
];
for (const d of DECKS) d.keys = d.keys.split(' ');

let mine = {}, deck = DECKS[0], keys = [], live = new Set(), holdable = new Set(), known = [], canPress = false, version = '', editing = false, byAct = new Map(), rev = -1;
try { const v = JSON.parse(localStorage.getItem('repeater.cockpit') || '{}'); if (v && typeof v === 'object') mine = v; } catch { /* first start */ }
const save = () => { try { localStorage.setItem('repeater.cockpit', JSON.stringify(mine)); } catch { /* private mode */ } };
const actionAt = (d, i) => { const v = mine[d.id]?.[i]; return typeof v === 'string' ? v : d.keys[i]; };
const labelOf = a => X[a]?.name || D.fields.get(byAct.get(a))?.label || F.actionLabel(a);

function toast(m) { const box = $('#toasts'); if (box.lastChild?.textContent === m) box.lastChild.remove(); const d = el('div', '', m); box.append(d); while (box.children.length > 2) box.firstChild.remove(); setTimeout(() => d.remove(), 3200); }
const why = () => !canPress ? 'This device may only watch' : !D.frame ? 'Not connected to the game' : D.status.actionsMessage || 'The game does not offer this right now';

async function loadActions() {
  rev = D.status.actionsRev; const get = async p => { const r = await fetch('/api/' + p); if (!r.ok) throw new Error(); return r.json(); };
  try { const [a, m] = await Promise.all([get('actions'), get('me')]); live = new Set(a.live.map(x => x.name)); known = [...new Map([...a.known, ...a.live].map(x => [x.name, x])).values()]; holdable = new Set(known.filter(x => x.holdable).map(x => x.name)); canPress = m.canPress; version = m.version; } catch { rev = -1; }
  refresh();
}
async function send(a, n) { // one press of the finger, one action
  let ok = false, m = 'Repeater is not running';
  try { const r = await fetch('/api/press', { method: 'POST', headers: { 'X-Repeater': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: a, holdMs: holdable.has(a) ? X[a]?.hold || 0 : 0 }) }); ok = r.ok; if (!ok) m = (await r.json().catch(() => ({}))).error || 'The game did not accept it'; } catch { /* m says it */ }
  n.dataset.hit = ok ? 'ok' : 'no'; setTimeout(() => delete n.dataset.hit, 520); if (!ok) toast(m);
}

function makeKey(a, i) {
  const n = el('button', 'k'), state = el('i'); n.type = 'button'; n.style.setProperty('--i', i); const box = el('span', 'k-i'); box.append(icon(a)); n.append(box, el('b', '', a ? labelOf(a) : 'Empty'), state);
  if (!a) n.dataset.empty = '1'; if (F.GUARDED.has(a)) { n.dataset.guard = '1'; state.textContent = 'Hold'; }
  let arm = 0;
  const off = () => { if (arm) { clearTimeout(arm); arm = 0; delete n.dataset.arm; toast('Keep pressing for a second to confirm'); } };
  const down = e => {
    if (e.type === 'pointerdown' && e.button !== 0 || e.type === 'keydown' && (e.repeat || e.key !== 'Enter' && e.key !== ' ')) return; if (e.type === 'keydown') e.preventDefault();
    if (editing) { pick(i); return; } if (!a || arm) return;
    const q = n.getBoundingClientRect(), r = el('span', 'k-r'); r.style.left = (e.clientX ?? q.left + q.width / 2) - q.left + 'px'; r.style.top = (e.clientY ?? q.top + q.height / 2) - q.top + 'px'; n.append(r); setTimeout(() => r.remove(), 650);
    if (!canPress || !live.has(a)) { n.dataset.hit = 'no'; setTimeout(() => delete n.dataset.hit, 520); toast(why()); return; }
    if (F.GUARDED.has(a)) { n.dataset.arm = '1'; arm = setTimeout(() => { arm = 0; delete n.dataset.arm; send(a, n); }, 1200); } else send(a, n);
  };
  n.addEventListener('pointerdown', down); n.addEventListener('keydown', down); for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) n.addEventListener(t, off); n.addEventListener('contextmenu', e => e.preventDefault());
  return { n, a, state, x: X[a] || {}, f: byAct.get(a) };
}
function open(id) {
  const next = DECKS.find(d => d.id === id) || DECKS[0], dir = DECKS.indexOf(next) - DECKS.indexOf(deck); deck = next; const box = $('#keys');
  keys = Array.from({ length: 20 }, (_, i) => makeKey(actionAt(deck, i), i)); box.replaceChildren(...keys.map(k => k.n)); box.style.setProperty('--dir', dir < 0 ? -1 : 1); box.classList.remove('enter'); void box.offsetWidth; box.classList.add('enter');
  const nav = $('#decks'); for (const b of nav.querySelectorAll('button[data-id]')) { const on = b.dataset.id === deck.id; on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); if (on) { nav.style.setProperty('--x', b.offsetLeft + 'px'); nav.style.setProperty('--w', b.offsetWidth + 'px'); } }
  refresh();
}
function refresh() {
  for (const k of keys) {
    if (!k.a) continue; const ok = canPress && live.has(k.a), x = k.x; let tone = '', text = '';
    if (x.lit) { const v = D.raw(x.lit); tone = v === x.is ? 'on' : 'off'; text = v === x.is ? 'Active' : ''; }
    if (x.state) { tone = D.raw(x.state) === undefined ? 'na' : 'on'; text = D.both(x.state); if (tone === 'on' && D.raw(x.busy) === false) { tone = 'warn'; text += ', spooling'; } }
    else if (!x.lit && k.f) { tone = D.tone(k.f) || 'off'; text = tone === 'na' ? '' : D.both(k.f); }
    if (x.fill) { const v = D.raw(x.fill) || 0, s = D.raw(x.lit); css(k.n, '--p', v.toFixed(3)); text = s === 'TRAVELING' ? 'Travelling' : v >= .985 ? 'Ready' : v > .01 ? Math.round(v * 100) + '%' : ''; if (v >= .985 && s !== 'TRAVELING') tone = 'on'; }
    if (tone === 'na') tone = '';
    if (!k.n.dataset.guard) put(k.state, text); flag(k.n, 'tone', tone); flag(k.n, 'dead', ok ? '' : '1');
    if (k.tone !== undefined && k.tone !== tone && tone && k.tone) { k.n.classList.remove('turn'); void k.n.offsetWidth; k.n.classList.add('turn'); } k.tone = tone;
    if (tone === 'on' || tone === 'off') { const p = String(tone === 'on'); if (k.n.getAttribute('aria-pressed') !== p) k.n.setAttribute('aria-pressed', p); }
  }
}

// ---------------------------------------------------------------- changing buttons

function edit(v) { editing = v; document.body.classList.toggle('editing', v); $('#b-edit').setAttribute('aria-pressed', v); $('#pick')?.remove(); if (v) toast('Touch the button you want to change'); }
function pick(i) {
  $('#pick')?.remove(); const box = el('div'), head = el('div', 'p-h'), list = el('div', 'p-l'), was = actionAt(deck, i); box.id = 'pick'; $('#deck').append(box);
  const set = a => { const m = mine[deck.id] && typeof mine[deck.id] === 'object' ? mine[deck.id] : {}; if (a === null) delete m[i]; else m[i] = a; mine[deck.id] = m; save(); box.remove(); open(deck.id); };
  const b = (t, f, c) => { const n = el('button', c || 'btn', t); n.type = 'button'; n.onclick = f; return n; };
  head.append(el('strong', '', was ? 'Replace ' + labelOf(was) : 'Choose a button'), b('Leave empty', () => set('')), b('Original', () => set(null)), b('Cancel', () => box.remove()));
  const groups = new Map(); for (const a of known) { const g = F.CATEGORY[a.category] || F.humanize(a.category); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a.name); }
  for (const [g, names] of groups) { list.append(el('h3', '', g)); const r = el('div', 'p-g'); for (const a of names) { const n = b('', () => set(a), 'p-k'); n.append(icon(a), el('span', '', labelOf(a))); r.append(n); } list.append(r); }
  box.append(head, list);
}

// ---------------------------------------------------------------- systems, on the left

const left = $('#systems'), parts = [];
const card = (title, cls) => { const s = el('section', 'card ' + (cls || '')); if (title) s.append(el('h3', '', title)); left.append(s); return s; };
function buildSystems() {
  const lamps = card('Systems', 'ship'), grid = el('div', 'lp'); lamps.append(grid);
  for (const t of ['PWR', 'WPN', 'THR', 'SHLD', 'COOL', 'QDRV', 'RADR', 'PROX', 'HIT', 'MISL']) {
    const id = VS + 'annunciators.' + t.toLowerCase(), n = el('span', '', t); grid.append(n); parts.push(() => { const r = D.raw(id); flag(n, 'tone', D.tone(id) || 'na'); flag(n, 'flash', F.flashing(r) ? '1' : ''); });
  }
  const tanks = card('Reserves', 'ship tanks'), row = el('div', 'tk'); tanks.append(row);
  for (const [t, id] of [['Hydrogen', FI + 'hydrogen_fuel'], ['Quantum', FI + 'quantum_fuel'], ['Boost', FI + 'boost.reserves']]) {
    const n = el('div', 'tank'), g = el('div', 'glass'), l = el('div', 'liquid'), v = el('b'); g.append(l); n.append(g, v, el('span', '', t)); row.append(n); let last;
    parts.push(() => { const x = D.val(id), c = D.tone(id); css(l, '--v', x === undefined ? '0' : Math.max(0, Math.min(1, x)).toFixed(3)); put(v, D.both(id)); flag(n, 'tone', c === 'bad' || c === 'warn' ? c : ''); flag(n, 'move', x !== undefined && last !== undefined && Math.abs(x - last) > .0004 ? (x > last ? 'up' : 'down') : ''); last = x; });
  }
  const job = card('Contract', 'foot'), jt = el('p', 'j-t'), jo = el('p', 'j-o'), jp = el('div', 'j-p'); job.append(jt, jo, jp); let made = -1;
  parts.push(() => { const d = D.raw('actor.state.tracked_contract.details'); put(jt, d?.title || 'No contract tracked'); put(jo, d ? d.current_objective?.text || 'All objectives done' : 'Track one in mobiGlas and it shows here.'); const n = Math.min(24, d?.objectives_total || 0); if (n !== made) { made = n; jp.replaceChildren(...Array.from({ length: n }, () => el('i'))); } [...jp.children].forEach((x, i) => flag(x, 'on', i < d.objectives_completed ? '1' : '')); });
  const log = card('Log', 'foot log'), ul = el('ul'), none = el('p', 'j-o', 'Seat changes, spawns and deaths appear here.'); log.append(none, ul); D.on.log.push(m => { for (const e of m.entries) { const li = el('li'), t = new Date(e.time); none.hidden = true; li.append(el('time', '', isNaN(t) ? '' : t.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })), el('span', '', F.humanize(String(e.type).replace(/^ACTOR_/, '').toLowerCase()))); ul.prepend(li); while (ul.children.length > 6) ul.lastChild.remove(); } });
  const body = card('Pilot', 'ship vit'); for (const [t, k] of [['Health', 'health'], ['Oxygen', 'oxygen'], ['Food', 'hunger'], ['Water', 'thirst']]) {
    const id = 'actor.vitals.' + k, n = el('div', 'vt'), b = el('span', 'vb'), v = el('b'); n.append(el('span', '', t), b, v); body.append(n); parts.push(() => { const g = D.raw(id), x = g?.max > 0 ? g.current / g.max : 0, c = D.tone(id); css(b, '--v', x.toFixed(3)); put(v, D.both(id)); flag(n, 'tone', c === 'bad' || c === 'warn' ? c : ''); });
  }
  const link = card('', 'lk'); for (const [t, id] of [['FPS', DB + 'fps'], ['Ping', DB + 'network.ping_ms'], ['Server', DB + 'server.fps']]) { const n = el('div'), v = el('b'); n.append(v, el('span', '', t)); link.append(n); parts.push(() => { put(v, D.show(id)[0]); const c = D.tone(id); flag(n, 'tone', c === 'bad' || c === 'warn' ? c : ''); }); }
}

// ---------------------------------------------------------------- the loop: the game sends 20 pictures a second, the panels need fewer

let ctx = '', since = 0, now = '', at = 0;
function follow() { // the deck changes when what you do changes. A deck opened by hand stays until then.
  if (!D.frame) return; const c = F.contextOf(D.frame), t = Date.now(); if (c !== ctx) { ctx = c; since = t; } if (!c || c === now || t - since < 800) return; now = c; if (editing) return; const d = DECKS.find(d => d.when.includes(c)); if (d && d !== deck) open(d.id);
}
function tick(force) { const t = performance.now(); if (force !== true && D.frame && t - at < 90) return; at = t; for (const p of parts) p(); refresh(); follow(); document.body.dataset.in = D.frame?.vehicle ? 'ship' : 'foot'; }

let ready = false;
D.on.look.push(() => {
  if (ready) return; ready = true; for (const [id, d] of D.fields) if (d.act && !byAct.has(d.act)) byAct.set(d.act, id);
  const nav = $('#decks'); for (const d of DECKS) { const b = el('button', '', d.name); b.type = 'button'; b.dataset.id = d.id; b.onclick = () => { if (editing) $('#pick')?.remove(); open(d.id); }; nav.append(b); }
  const e = el('button', 'b-edit'); e.id = 'b-edit'; e.type = 'button'; e.title = 'Change buttons'; e.setAttribute('aria-label', 'Change buttons'); const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500'); s.append(p); e.append(s); e.onclick = () => edit(!editing); nav.append(e);
  buildSystems(); document.body.classList.add('ready'); D.resize(); open('flight'); tick(true); loadActions();
});
$('#p-edit').onclick = () => edit(!editing); if (new URLSearchParams(location.search).has('panel')) T.start(D);
D.on.status.push(() => { if (D.status.actionsRev !== rev) loadActions(); refresh(); });
D.on.frame.push(tick);
new ResizeObserver(() => D.resize()).observe($('#deck')); addEventListener('resize', () => { if (ready) open(deck.id); });
