// The passive display: full-screen scenes that follow the game. It only reads.
// There is no code in this file that sends an action. The cockpit view (cockpit.js) draws the same
// scenes between its two panels: they cover part of the picture, and L keeps the scenes out of it.

import * as F from './fields.js';
import { THEMES } from './defaults.js';

// Anything that goes wrong is written on the screen: a phone has no console to look at.
const trouble = m => { const n = document.querySelector('#note'); n.hidden = false; n.textContent = 'The display stopped: ' + m; };
addEventListener('error', e => trouble(e.message)); addEventListener('unhandledrejection', e => trouble(e.reason?.message || e.reason));
const $ = s => document.querySelector(s), cv = $('#c'), cx = cv.getContext('2d', { alpha: false });
const FI = 'vehicle.state.flight.instruments.', VS = 'vehicle.state.', TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const SCENES = { auto: 'Follow the game', flight: 'Flight', combat: 'Combat', quantum: 'Quantum travel', landing: 'Landing', foot: 'On foot', standby: 'Standby' };

let opts = { scene: 'auto', flash: 'full', sound: true, news: true, hit: true, fx: true, hide: false };
try { opts = { ...opts, ...JSON.parse(localStorage.getItem('repeater.display') || '{}') }; } catch { /* first start */ }
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let C = { ...THEMES.holo }, units = {}, alerts = [], fields = new Map();
let frame = null, status = { state: 'lost', message: 'Connecting to Repeater' }, frameAt = 0;

// ---------------------------------------------------------------- data

const val = id => { const d = fields.get(id); return d && frame ? d.get(frame) : undefined; };
const raw = p => frame ? F.at(frame, p) : undefined;
const show = (id, o = {}) => { const d = fields.get(id); return d ? F.text(d, val(id), units, { hide: opts.hide, ...o }) : [F.NONE, '']; };
const both = (id, o) => { const [t, u] = show(id, o); return u ? t + (u === '%' || u === '°' ? u : ' ' + u) : t; };
const tone = id => { const d = fields.get(id); return d ? F.tone(d, val(id), units) : ''; };
const ink = t => ({ warn: C.warn, bad: C.bad, on: C.good, target: C.target }[t]);

// glide moves a shown number towards the last one received, so 20 values a second look continuous.
const G = {}; let dt = .033;
function glide(k, v, rate = 9) {
  if (typeof v !== 'number' || !isFinite(v)) { delete G[k]; return undefined; }
  if (G[k] === undefined || Math.abs(v - G[k]) < 1e-9) G[k] = v; else G[k] += (v - G[k]) * (1 - Math.exp(-dt * rate));
  return G[k];
}

// ---------------------------------------------------------------- drawing kit. All sizes are in u, 1/90 of a 16:9 screen's height.

let W = 0, H = 0, VW = 0, u = 1, least = 0, tall = false, L = {};
export const cockpit = document.body.dataset.view === 'cockpit';
// what the panels of the cockpit view take from the left, right and bottom, in CSS pixels
const taken = () => { const o = { l: 0, r: 0, b: 0 }; if (cockpit) for (const n of document.querySelectorAll('[data-side]')) { const x = n.offsetLeft, w = n.offsetWidth; if (!w) continue; if (w > innerWidth * .8) o.b = innerHeight - n.offsetTop; else if (n.dataset.side === 'l') o.l = x + w; else o.r = innerWidth - x; } return o; }; // offsets, because the panels slide in
export function resize() {
  const w = innerWidth, h = innerHeight, t = taken(); let k = Math.min(devicePixelRatio || 1, 2);
  k *= Math.min(1, Math.sqrt(2560 * 1440 / (w * h * k * k))); // more pixels than this only cost GPU time
  W = cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); H = Math.max(1, cv.height - Math.round(t.b * k)); const x0 = t.l * k; VW = Math.max(1, W - x0 - t.r * k); tall = VW < H * 1.05;
  least = 9.5 * k; // on a phone, small text would otherwise shrink to nothing
  u = tall ? Math.min(VW / 90, H / 156) : Math.min(VW / 160, H / 90);
  // stack: a phone held upright. The columns stay near the middle on a very wide screen.
  const stack = tall && VW < 125 * u, side = Math.max((cockpit ? 3.5 : 5) * u, (VW - 184 * u) / 2), m = x0 + side, mr = x0 + VW - side, col = tall ? VW / 2 - 8 * u : 37 * u, yc = tall ? H - 68 * u : 21 * u;
  L = { m, mr, stack, col, xl: m, xr: mr - col, hl: m, hr: mr - col, yc, cx: x0 + VW / 2, cy: tall ? yc / 2 + 4 * u : H * .485, b: H - (stack ? 24 : 14) * u };
  document.documentElement.style.setProperty('--cx', L.cx / k + 'px');
}
addEventListener('resize', resize); resize();

const rgba = (hex, a) => hex + Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, '0');
// txt writes one line. A text wider than o.fit gets smaller, down to o.min of its size, and is then
// cut with an ellipsis. Numbers are never cut. It returns the width of what it wrote.
const NUMBER = /^[\u2212-]?\d[\d\s.,:]*\S{0,5}$/; // with or without a unit
function txt(s, x, y, size, o = {}) {
  s = String(s); size = Math.max(size, least / u) * u; let k = 1; const sp = (o.sp || 0) * size;
  const set = q => { k = q; cx.font = `${o.w || 500} ${size * k}px ${o.f || 'Oxanium'}, sans-serif`; cx.letterSpacing = sp * k + 'px'; }, wide = t => cx.measureText(t).width - sp * k; // the last letter has no gap after it
  set(1); let w = wide(s);
  if (o.fit && w > o.fit) {
    set(Math.max(o.fit / w, NUMBER.test(s) ? 0 : Math.min(1, Math.max(least / size, o.min ?? .74)))); w = wide(s);
    if (w > o.fit + .5 && !NUMBER.test(s)) { let a = 0, b = s.length; while (a < b) { const m = (a + b + 1) >> 1; if (wide(s.slice(0, m).trimEnd() + '…') <= o.fit) a = m; else b = m - 1; } s = s.slice(0, a).trimEnd() + '…'; w = wide(s); }
  }
  cx.textAlign = o.al || 'left'; cx.textBaseline = o.bl || 'middle'; cx.fillStyle = o.c || C.text;
  if (o.glow) { cx.shadowColor = o.gc || C.accent; cx.shadowBlur = o.glow * u; }
  cx.fillText(s, x + (o.al === 'center' ? sp * k / 2 : o.al === 'right' ? sp * k : 0), y); cx.shadowBlur = 0; cx.letterSpacing = '0px'; return w;
}
const cap = (s, x, y, o = {}) => txt(String(s).toUpperCase(), x, y, o.size || 1.7, { w: 700, sp: .16, c: C.accent, ...o });
function wrap(s, x, y, size, w, lines, o = {}) {
  size = Math.max(size, least / u); cx.font = `${o.w || 500} ${size * u}px Oxanium, sans-serif`; const out = []; let cur = '';
  for (const word of s.split(/\s+/)) { const t = cur ? cur + ' ' + word : word; if (cx.measureText(t).width > w && cur) { out.push(cur); cur = word; } else cur = t; }
  if (cur) out.push(cur); if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/[,.:]$/, '') + '…'; }
  out.forEach((l, i) => txt(l, x, y + i * size * 1.3 * u, size, { ...o, fit: w })); return out.length;
}
function line(pts, color, w = .15) { cx.strokeStyle = color; cx.lineWidth = w * u; cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.stroke(); }
function head(s, x, y, w) {
  cx.fillStyle = C.accent; cx.beginPath(); cx.moveTo(x + .5 * u, y - .8 * u); cx.lineTo(x + 1.2 * u, y - .8 * u); cx.lineTo(x + .7 * u, y + .8 * u); cx.lineTo(x, y + .8 * u); cx.fill();
  const m = cap(s, x + 2.2 * u, y + .1 * u, { fit: w - 3 * u, min: .85 }); const g = cx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, rgba(C.accent, .5)); g.addColorStop(1, rgba(C.accent, 0));
  if (m + 4 * u < w) line([[x + m + 3 * u, y], [x + m + 3 * u + (w - m - 3 * u) * intro, y]], g, .12);
}
// A scene opens: rings fill, lines draw, the columns slide in. 0 to 1 within a second.
let intro = 1, sceneAt = Date.now();
// ring draws an arc in segments: the first part lit, the rest dim. Angles in turns, 0 at the top, clockwise.
function ring(x, y, r, from, span, v, n, w, color, o = {}) {
  const gap = o.gap ?? .3, step = span / n, on = Math.round(clamp(v, 0, 1) * n * intro), a = t => (t - .25) * TAU;
  const seg = (i0, i1) => { cx.beginPath(); for (let i = i0; i < i1; i++) { const s = a(from + step * (i + gap / 2)), e = a(from + step * (i + 1 - gap / 2)); cx.moveTo(x + r * Math.cos(s), y + r * Math.sin(s)); cx.arc(x, y, r, s, e, span < 0); } };
  cx.lineWidth = w * u; cx.strokeStyle = o.off || rgba(C.accent, .13); seg(on, n); cx.stroke();
  if (on > 0) { seg(0, on); cx.lineWidth = w * 2.4 * u; cx.strokeStyle = rgba(color, .13); cx.stroke(); cx.lineWidth = w * u; cx.strokeStyle = color; cx.stroke(); }
}
const circle = (x, y, r, color, w = .12, dash) => { cx.strokeStyle = color; cx.lineWidth = w * u; if (dash) cx.setLineDash(dash.map(d => d * u)); cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.stroke(); cx.setLineDash([]); };
function meter(label, id, x, y, w, o = {}) {
  const d = fields.get(id), v = val(id), [lo, hi] = d ? [F.minOf(d, units), F.maxOf(d, v, units) ?? 100] : [0, 100];
  const s = d ? F.scalar(d, v, units) : undefined, p = glide('m' + id, s === undefined ? undefined : clamp((s - lo) / (hi - lo), 0, 1)) ?? 0, t = tone(id), col = ink(t === 'on' ? '' : t) || C.accent, n = Math.max(8, Math.round(w / (1.15 * u))), h = 1.7 * u;
  cap(label, x, y, { size: 1.5, c: C.dim }); txt(both(id), x + w, y, 2.2, { al: 'right', w: 700, c: ink(t === 'on' ? '' : t) || C.text });
  const yy = y + 1.8 * u, sw = w / n, sk = .5 * u, on = Math.round(p * n * intro);
  for (const [a, b, c] of [[on, n, rgba(C.accent, .13)], [0, on, col]]) { cx.fillStyle = c; cx.beginPath(); for (let i = a; i < b; i++) { const q = x + i * sw; cx.moveTo(q + sk, yy); cx.lineTo(q + sw * .72 + sk, yy); cx.lineTo(q + sw * .72, yy + h); cx.lineTo(q, yy + h); } cx.fill(); }
  return y + (o.h || 7) * u;
}
function pair(label, value, x, y, w, c) { const lw = cap(label, x, y, { size: 1.5, c: C.dim, fit: w * .68 }); txt(value, x + w, y, 2.4, { al: 'right', w: 700, c: c || C.text, fit: w - lw - 2 * u }); line([[x, y + 2.1 * u], [x + w, y + 2.1 * u]], rgba(C.accent, .16), .1); return y + 4.4 * u; }

// ---------------------------------------------------------------- backgrounds

const stars = Array.from({ length: 420 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
let drift = 0, floor = 0;
function space(speed, streak, bend = 0, tint = C.text) {
  const f = Math.max(W, H) * .55, go = calm.matches ? speed * .15 : speed; cx.lineCap = 'round';
  for (const near of [0, 1]) {
    cx.beginPath(); cx.lineWidth = (near ? .22 : .12) * u; cx.strokeStyle = rgba(tint, near ? .85 : .4);
    for (const s of stars) {
      if (near !== (s.z < .45 ? 1 : 0)) continue;
      const z0 = s.z + .03, z1 = z0 + streak, px = (z, sx) => L.cx + (sx / z + bend) * f * .5, py = z => L.cy + s.y / z * f * .5;
      const x = px(z0, s.x), y = py(z0); if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue;
      cx.moveTo(x, y); cx.lineTo(streak ? px(z1, s.x) : x + .01, streak ? py(z1) : y);
    }
    cx.stroke();
  }
  for (const s of stars) { s.z -= go * dt; if (s.z <= 0) { s.z += 1; s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; } }
  cx.lineCap = 'butt';
}
function terrain(climb, speed, alt) {
  const a = clamp(1.15 - Math.log10(Math.max(1, alt)) / 4.6, .12, .8), hz = L.cy + clamp(climb, -60, 60) * .55 * u + 6 * u, k = clamp(speed / 150, 0, 6);
  if (!calm.matches) floor = (floor + k * dt * .8) % 1;
  cx.fillStyle = rgba(C.bg, .85); cx.fillRect(0, hz, W, H); // no stars below the horizon
  const g = cx.createLinearGradient(0, hz, 0, H); g.addColorStop(0, rgba(C.accent, .16 * a)); g.addColorStop(.25, rgba(C.accent, .03)); g.addColorStop(1, rgba(C.accent, 0)); cx.fillStyle = g; cx.fillRect(0, hz, W, H - hz);
  line([[0, hz], [W, hz]], rgba(C.accent, .75 * a), .2); cx.lineWidth = .13 * u; cx.strokeStyle = rgba(C.accent, .32 * a); cx.beginPath();
  for (let i = -24; i <= 24; i++) { cx.moveTo(L.cx + i * 2.4 * u, hz); cx.lineTo(L.cx + i * 26 * u, hz + 90 * u); }
  for (let i = 0; i < 18; i++) { const z = i + 1 - floor, y = hz + 62 * u / z; if (y < H + 5) { cx.moveTo(0, y); cx.lineTo(W, y); } }
  cx.stroke();
}

// nebula: soft clouds in the colours of the theme, painted once and moved slowly
let cloud = null, cloudOf = '';
function nebula(t) {
  if (cloudOf !== C.accent + C.target + C.bg) {
    cloudOf = C.accent + C.target + C.bg; cloud = document.createElement('canvas'); cloud.width = 384; cloud.height = 216; const g = cloud.getContext('2d'); g.globalCompositeOperation = 'lighter';
    for (const [x, y, r, c, a] of [[70, 60, 120, C.accent, .13], [300, 150, 140, C.accent, .1], [230, 40, 90, C.target, .07], [130, 180, 100, C.target, .05], [350, 30, 80, C.accent, .08], [20, 190, 90, C.accent, .07]]) { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgba(c, a)); q.addColorStop(.5, rgba(c, a * .4)); q.addColorStop(1, rgba(c, 0)); g.fillStyle = q; g.fillRect(0, 0, 384, 216); }
  }
  const k = calm.matches ? 0 : t / 1000, z = 1.25, w = W * z, h = Math.max(H, W * .5) * z; cx.drawImage(cloud, -W * .125 + Math.sin(k / 23) * W * .1, -(h - H) / 2 + Math.cos(k / 31) * H * .1, w, h);
}
// orbit: slow marks around a ring, and a beam that sweeps inside it
function orbit(x, y, r, t, c = C.accent, beam = 0) {
  const k = calm.matches ? 0 : t / 1000; cx.lineDashOffset = -k * 1.2 * u; circle(x, y, r, rgba(c, .32), .14, [.35, 1.5]); cx.lineDashOffset = 0; cx.lineWidth = .38 * u;
  for (const [v, s, a] of [[.09, .055, .75], [-.06, .03, .5]]) for (const o of [0, .5]) { const q = (k * v + o) * TAU; cx.strokeStyle = rgba(c, a * intro); cx.beginPath(); cx.arc(x, y, r * (v > 0 ? 1 : 1.035), q, q + s * TAU); cx.stroke(); }
  if (beam && !calm.matches && cx.createConicGradient) { const g = cx.createConicGradient(k * 1.1 % TAU, x, y); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.82, rgba(c, 0)); g.addColorStop(.995, rgba(c, beam)); g.addColorStop(1, rgba(c, 0)); cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * .96, 0, TAU); cx.fill(); }
}
// tunnel: hoops that rush past during quantum travel
function tunnel(k, t) {
  if (k < .02) return; const q = calm.matches ? .4 : t / 1500;
  for (let i = 0; i < 9; i++) { const p = (q + i / 9) % 1, r = 5 * u * Math.exp(p * 4), a = k * .55 * Math.sin(Math.PI * p); cx.strokeStyle = rgba(i % 3 ? C.accent : C.target, a); cx.lineWidth = (.1 + p * 1.1) * u; cx.beginPath(); for (let j = 0; j < 8; j++) { const w = (j / 8 + p * .12 + .0625) * TAU; j ? cx.lineTo(L.cx + r * 1.25 * Math.cos(w), L.cy + r * Math.sin(w)) : cx.moveTo(L.cx + r * 1.25 * Math.cos(w), L.cy + r * Math.sin(w)); } cx.closePath(); cx.stroke(); }
}

// ---------------------------------------------------------------- the ship and its shields

const SHIP = [[0, -25], [6, -8], [18, 4], [18, 10], [7, 8], [5, 18], [-5, 18], [-7, 8], [-18, 10], [-18, 4], [-6, -8]];
const INNER = [[[0, -25], [0, -10]], [[-6, -8], [0, -4], [6, -8]], [[-5, 18], [-3, 10], [3, 10], [5, 18]]];
const hits = [0, 0, 0, 0]; let lastFaces = null;
const FACES = { 1: [[0, 1]], 2: [[0, .46], [.5, .46]], 4: [[0, .225], [.5, .225], [.75, .225], [.25, .225]] };
function ship(x, y, r, big) {
  const k = r / 37, hull = val(VS + 'health'), h = glide('hull', hull), t = tone(VS + 'health'), col = ink(t) || C.accent, faces = raw(VS + 'shields.faces') || [], n = FACES[faces.length] ? faces.length : 0;
  circle(x, y, r * .77, rgba(C.accent, .35), .12, [.25, .9]); circle(x, y, r * 1.13, rgba(C.accent, .2), .1);
  (FACES[n] || FACES[4]).forEach(([mid, span], i) => {
    const v = n ? glide('f' + i, faces[i] ?? 0) : 0, c = v <= .25 ? C.bad : v <= .5 ? C.warn : C.good, segs = Math.round(span * (big ? 110 : 80)), half = Math.max(2, Math.round(segs / 2)), w = big ? 3 : 2, off = hits[i] > .05 ? rgba(C.bad, .2 + .5 * hits[i]) : undefined;
    ring(x, y, r, mid, span / 2, v, half, w, c, { off }); ring(x, y, r, mid, -span / 2, v, half, w, c, { off });
    if (hits[i] > .02) { cx.strokeStyle = rgba(C.bad, hits[i]); cx.lineWidth = .5 * u; cx.beginPath(); cx.arc(x, y, r * (1.13 + .22 * (1 - hits[i])), (mid - span / 2 - .25) * TAU, (mid + span / 2 - .25) * TAU); cx.stroke(); }
    if (n && faceUp[i]?.up) { const now = performance.now(); shine(x, y, r, mid, span / 2, v, w, now, .5); shine(x, y, r, mid, -span / 2, v, w, now, .5); }
    const q = r * .885, a = (mid - .25) * TAU; if (big && n > 1) txt(Math.round(v * 100) + '%', x + q * .9 * Math.cos(a), y + q * .9 * Math.sin(a), 2.7, { al: 'center', w: 700, f: 'Titillium', c: v <= .5 ? c : C.text });
  });
  const poly = pts => { cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(x + p[0] * k, y + (p[1] + 2) * k) : cx.moveTo(x + p[0] * k, y + (p[1] + 2) * k)); };
  poly(SHIP); cx.closePath(); cx.fillStyle = rgba(col, .1); cx.fill();
  if (h !== undefined) { cx.save(); cx.clip(); const y1 = y + 20 * k, y0 = y1 - 45 * k * h; const g = cx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, rgba(col, .38)); g.addColorStop(1, rgba(col, .1)); cx.fillStyle = g; cx.fillRect(x - 20 * k, y0, 40 * k, y1 - y0); cx.restore(); }
  poly(SHIP); cx.closePath(); cx.strokeStyle = rgba(col, .25); cx.lineWidth = .8 * u; cx.stroke(); cx.strokeStyle = col; cx.lineWidth = .22 * u; cx.stroke();
  if (opts.fx && fx.repair > .02) { // repair: a line scans the hull and leaves sparks
    const now = performance.now(), sy = y + (calm.matches ? 0 : Math.sin(now / 700) * 20 * k); cx.save(); poly(SHIP); cx.closePath(); cx.clip(); const g = cx.createLinearGradient(0, sy - 7 * k, 0, sy + 7 * k); g.addColorStop(0, rgba(C.good, 0)); g.addColorStop(.5, rgba(C.good, .6 * fx.repair)); g.addColorStop(1, rgba(C.good, 0)); cx.fillStyle = g; cx.fillRect(x - 20 * k, sy - 7 * k, 40 * k, 14 * k); cx.restore(); line([[x - 21 * k, sy], [x + 21 * k, sy]], rgba(C.good, .9 * fx.repair), .22);
    if (Math.random() < dt * 16) { const a = Math.random() * TAU; bit({ k: 'shard', x: x + (Math.random() - .5) * 26 * k, y: sy, vx: Math.cos(a) * 9 * u, vy: Math.sin(a) * 9 * u, s: .35 + Math.random() * .4, life: .5, spin: 5 }); }
  }
  for (const p of INNER) { poly(p); cx.strokeStyle = rgba(col, .5); cx.lineWidth = .13 * u; cx.stroke(); }
}
// The ship is hit when a shield face or the hull drops, or when the ship's own HIT lamp comes on.
// The lamp counts only as it comes on: it can stay lit after the hit.
const LAMP_ON = /^(MINOR|MAJOR)_/;
let lastHull, lampAt = 0, struckAt = 0, strike = 0, lastShip;
function watchHits() {
  const now = Date.now(), f = raw(VS + 'shields.faces'), hull = raw(VS + 'health'), id = raw(VS + 'class_name'), lamp = LAMP_ON.test(raw(VS + 'annunciators.hit') || '');
  let hit = false;
  if (!frame.vehicle || id !== lastShip) { lastShip = id; lastFaces = null; lastHull = undefined; lampAt = lamp ? now : 0; for (const k of ['hull', 'h2', 'qt']) delete rises[k]; faceUp = []; fullAt = 0; wasLanded = wasTravel = undefined; } // another ship is not damage
  else {
    if (lamp && now - lampAt > 1500) hit = true; if (lamp) lampAt = now;
    if (hull !== undefined && lastHull - hull > .0005) hit = true;
    if (f && lastFaces && f.length === lastFaces.length) {
      const down = f.map((v, i) => lastFaces[i] - v > .012), off = raw(VS + 'power.shield_generators') === false || raw(VS + 'master_mode.mode') === 'NAVIGATION'; // shields that switch off drop too
      if (!off && down.some(Boolean) && (f.length === 1 || !down.every(Boolean))) { hit = true; down.forEach((d, i) => { if (d) hits[i] = 1; }); }
    }
  }
  lastFaces = f ? [...f] : null; lastHull = hull;
  if (hit && now - struckAt > 700) { struckAt = now; strike = 1; } // under steady fire this is 1.4 flashes a second, see PULSE
}

// ---------------------------------------------------------------- effects: the display notices what changes and shows it
//
// The game sends levels, not events. A rise is found by comparing levels: "Healing" is health that goes up.

const fx = { healing: 0, repair: 0, face: [0, 0, 0, 0], shock: [], bits: [], chips: [], jump: 0, hurt: 0 };
const rises = {}; let quietUntil = 0, faceUp = [], fullAt = 0, wasLanded, sink = 0, boosted = false, wasTravel;
const RISES = {
  // enough: how much makes it news. gap: the pause that ends it, in ms.
  health: { get: () => part('health'), enough: .01, gap: 1600, icon: 'plus', now: 'Healing', done: 'Healed', full: 'Fully healed', big: true },
  oxygen: { get: () => part('oxygen'), enough: .1, gap: 1200, icon: 'drop', now: 'Oxygen', done: 'Oxygen', full: 'Oxygen full' },
  hunger: { get: () => part('hunger'), enough: .03, gap: 1500, icon: 'plus', now: 'Eating', done: 'Food' },
  thirst: { get: () => part('thirst'), enough: .03, gap: 1500, icon: 'drop', now: 'Drinking', done: 'Water' },
  hull: { get: () => raw(VS + 'health'), enough: .005, gap: 1800, icon: 'wrench', now: 'Repairing', done: 'Hull repaired', full: 'Hull as new', big: true },
  // intakes refill hydrogen slowly in flight. Only a ship that stands still is being refuelled.
  h2: { get: () => (raw(FI + 'speed') || 0) < 5 ? val(FI + 'hydrogen_fuel') : undefined, enough: .01, gap: 2000, icon: 'drop', now: 'Refuelling', done: 'Hydrogen', full: 'Hydrogen full' },
  qt: { get: () => raw(FI + 'quantum_fuel'), enough: .01, gap: 2000, icon: 'drop', now: 'Refuelling quantum', done: 'Quantum fuel', full: 'Quantum fuel full' },
};
function part(k) { const g = raw('actor.vitals.' + k); return g && g.max > 0 && g.current !== undefined ? g.current / g.max : undefined; }
function chip(key, o) { // one small sign per thing; it is updated, not repeated
  let c = fx.chips.find(c => c.key === key); if (!c) { c = { key, t: 0 }; fx.chips.push(c); if (fx.chips.length > 6) fx.chips.shift(); }
  Object.assign(c, o); c.until = Date.now() + (o.stay || 2600); return c;
}
const wave = (o = {}) => { if (fx.shock.length < 6) fx.shock.push({ t: 0, life: 1.1, r0: 18, r1: 70, c: C.accent, ...o }); };
function forget() { // a new body, another ship: what changed is not healing or repair
  for (const k in rises) delete rises[k]; faceUp = []; fullAt = 0; wasLanded = wasTravel = undefined; fx.chips.length = fx.shock.length = fx.bits.length = 0; fx.healing = fx.repair = 0; bodyAt = undefined;
}
let bodyAt, bodyFrom = 0, bodyTime = 0;
function watchFx() {
  const now = Date.now(); if (!opts.fx) { if (fx.chips.length) forget(); }
  for (const [k, d] of Object.entries(RISES)) {
    const v = d.get(), s = rises[k]; if (v === undefined || now < quietUntil) { delete rises[k]; continue; }
    if (!s) { rises[k] = { v, from: v, at: 0, on: false }; continue; }
    if (v > s.v + 1e-4 && s.v > 0) { // from nothing to something is a new body or a power-up
      if (now - s.at > d.gap && !s.on) s.from = s.v; s.at = now;
      if (!s.on && v - s.from >= d.enough) { s.on = true; if (opts.fx && d.big) wave({ c: C.good }); }
    } else if (v < s.v - 1e-4 && !s.on) s.from = v;
    s.v = v; if (!s.on) continue; const going = now - s.at < d.gap, full = v >= .995, gain = Math.round((v - s.from) * 100); if (gain < 0) { s.on = false; continue; }
    if (opts.fx && going) chip(k, { icon: d.icon, text: d.now, more: '+' + gain + '%', level: v, c: C.good, stay: d.gap + 200, busy: true });
    if (!going || full && now - s.at > 250) { s.on = false; if (opts.fx) { chip(k, { icon: d.icon, text: full && d.full || d.done, more: '+' + gain + '%', level: v, c: C.good, busy: false }); if (d.big && full) wave({ c: C.good, r1: 95, life: 1.4 }); } s.from = v; }
  }
  // the body is hurt when health drops fast. Slow bleeding shows in the ring and does not flash.
  const b = part('health'); if (b !== undefined && bodyAt !== undefined && now > quietUntil) {
    if (now - bodyTime > 500) { bodyFrom = bodyAt; bodyTime = now; } if (bodyFrom - b >= .015 && now - struckAt > 700) { struckAt = now; strike = 1; if (opts.fx) chip('hurt', { icon: 'down', text: 'Hit', more: '\u2212' + Math.round((bodyFrom - b) * 100) + '%', c: C.bad, stay: 1500 }); bodyFrom = b; bodyTime = now; }
  }
  bodyAt = b;
  // shields: a face that charges glows, a face that falls is called out
  const f = raw(VS + 'shields.faces') || [], off = raw(VS + 'power.shield_generators') === false || raw(VS + 'master_mode.mode') === 'NAVIGATION', names = f.length === 4 ? ['Front', 'Back', 'Left', 'Right'] : f.length === 2 ? ['Front', 'Back'] : ['Shield'];
  f.forEach((v, i) => {
    const s = faceUp[i] ||= { v, at: 0, low: v < .9, down: v <= .01 }; if (v > s.v + 1e-4) s.at = now; if (v < .9) s.low = true; if (v > .15) s.down = false;
    if (!off && opts.fx && v <= .01 && s.v > .01 && !s.down) { s.down = true; chip('sh' + i, { icon: 'shield', text: f.length > 1 ? names[i] + ' shield down' : 'Shield down', more: '', c: C.bad, stay: 3200 }); burst(i, f.length); }
    s.v = v; s.up = now - s.at < 400;
  });
  if (f.length && !off && f.every(v => v >= .995)) { if (opts.fx && faceUp.some(s => s.low) && now - fullAt > 4000) { fullAt = now; chip('shields', { icon: 'shield', text: 'Shields full', more: '', c: C.good }); wave({ c: C.good, r0: 24, r1: 44, life: .9 }); } for (const s of faceUp) s.low = false; }
  // touchdown and lift-off
  const land = raw(VS + 'flight.state.is_landed'), vs = raw(FI + 'vertical_speed_indicator'); if (land === false && vs < -.05) sink = vs;
  if (opts.fx && wasLanded !== undefined && land !== undefined && land !== wasLanded) { chip('land', { icon: land ? 'down' : 'up', text: land ? 'Touchdown' : 'Lift-off', more: land && sink ? F.num(Math.abs(sink), 1) + ' m/s' : '', c: land ? C.good : C.accent }); wave({ flat: true, r0: 6, r1: 70, y: 22, c: land ? C.good : C.accent, life: 1.3 }); wave({ flat: true, r0: 2, r1: 48, y: 22, c: C.accent, life: 1.6 }); sink = 0; }
  wasLanded = land;
  // the jump, and the way out of it
  const go = raw(VS + 'quantum_travel.state'); if (opts.fx && go !== undefined && wasTravel !== undefined && go !== wasTravel) { if (go === 'TRAVELING') { fx.jump = 1; wave({ c: C.accent, r0: 4, r1: 130, life: .9, w: 1.6 }); } else if (wasTravel === 'TRAVELING') { wave({ c: C.target, r0: 90, r1: 8, life: .8 }); wave({ c: C.accent, r0: 6, r1: 100, life: 1.5 }); } } wasTravel = go;
  const bo = !!raw(FI + 'boost.engaged'); if (opts.fx && bo && !boosted && scene === 'flight') wave({ r0: 25, r1: 40, life: .5 }); boosted = bo;
}
const rising = k => rises[k]?.on && Date.now() - rises[k].at < 700;

const bit = o => { if (!calm.matches && fx.bits.length < 90) fx.bits.push({ t: 0, life: 1.6, vx: 0, vy: 0, s: 1, k: 'plus', c: C.good, ...o }); };
function burst(i, n) { // pieces that fly off a shield face
  const a0 = (n === 1 ? 0 : [0, .5, .75, .25][i]) - .25, r = 27 * u; for (let k = 0; k < 22; k++) { const a = (a0 + (Math.random() - .5) * (n === 1 ? 1 : .22)) * TAU, v = (12 + Math.random() * 22) * u; bit({ k: 'shard', c: C.bad, x: L.cx + r * Math.cos(a), y: L.cy + r * Math.sin(a), vx: v * Math.cos(a), vy: v * Math.sin(a), life: .7 + Math.random() * .6, s: .6 + Math.random(), spin: Math.random() * 6 }); }
}
// shine runs a light along the lit part of a ring while its level rises
function shine(x, y, r, from, span, v, w, t, k = 1) {
  if (!opts.fx || k <= 0 || v <= 0) return; const p = calm.matches ? 1 : t / 1100 % 1.25, end = from + span * v; cx.save(); cx.lineWidth = w * u; cx.lineCap = 'butt';
  for (let i = 0; i < 5; i++) { const q = p - i * .035; if (q < 0 || q > 1) continue; const a = (from + (end - from) * q - .25) * TAU, d = Math.sign(span) * .012 * TAU; cx.strokeStyle = rgba('#ffffff', k * (.85 - i * .17)); cx.beginPath(); cx.arc(x, y, r, Math.min(a, a - d), Math.max(a, a - d)); cx.stroke(); }
  cx.restore();
}
const ICONS = { // drawn in a box from -1 to 1
  plus: () => { cx.rect(-.28, -.9, .56, 1.8); cx.rect(-.9, -.28, .62, .56); cx.rect(.28, -.28, .62, .56); },
  drop: () => { cx.moveTo(0, -1); cx.bezierCurveTo(.35, -.4, .75, -.05, .75, .35); cx.arc(0, .3, .75, .07, Math.PI - .07); cx.bezierCurveTo(-.75, -.05, -.35, -.4, 0, -1); },
  shield: () => { cx.moveTo(0, -1); cx.lineTo(.85, -.65); cx.lineTo(.75, .25); cx.lineTo(0, 1); cx.lineTo(-.75, .25); cx.lineTo(-.85, -.65); cx.closePath(); },
  wrench: () => { cx.moveTo(-.95, .6); cx.lineTo(.05, -.4); cx.lineTo(.05, -.8); cx.lineTo(.45, -1); cx.lineTo(.4, -.5); cx.lineTo(.6, -.3); cx.lineTo(1, -.4); cx.lineTo(.8, 0); cx.lineTo(.4, 0); cx.lineTo(-.6, .95); cx.closePath(); },
  up: () => { cx.moveTo(0, -.8); cx.lineTo(.85, .1); cx.lineTo(.3, .1); cx.lineTo(.3, .8); cx.lineTo(-.3, .8); cx.lineTo(-.3, .1); cx.lineTo(-.85, .1); cx.closePath(); },
  down: () => { cx.moveTo(0, .8); cx.lineTo(.85, -.1); cx.lineTo(.3, -.1); cx.lineTo(.3, -.8); cx.lineTo(-.3, -.8); cx.lineTo(-.3, -.1); cx.lineTo(-.85, -.1); cx.closePath(); },
  shard: () => { cx.moveTo(-.8, -.5); cx.lineTo(.9, 0); cx.lineTo(-.5, .7); cx.closePath(); },
};
function icon(k, x, y, s, c, a = 1, rot = 0) { cx.save(); cx.globalAlpha *= a; cx.translate(x, y); cx.rotate(rot); cx.scale(s, s); cx.beginPath(); ICONS[k](); cx.fillStyle = c; cx.fill(); cx.restore(); }

function drawFx(t, behind, above = 0) { // above: how much of the top the announcement or the alerts take, in u
  if (!opts.fx) return;
  if (behind) {
    fx.healing += ((rising('health') ? 1 : 0) - fx.healing) * (1 - Math.exp(-dt * 3)); fx.repair += ((rising('hull') ? 1 : 0) - fx.repair) * (1 - Math.exp(-dt * 4));
    if (fx.healing > .02) { // a green light that breathes, once in two seconds
      const a = fx.healing * (calm.matches ? .3 : .22 + .08 * Math.sin(t / 1000 * Math.PI)), g = cx.createLinearGradient(0, H, 0, H * .35); g.addColorStop(0, rgba(C.good, a)); g.addColorStop(1, rgba(C.good, 0)); cx.fillStyle = g; cx.fillRect(0, 0, W, H); edges(C.good, a * .9);
      if (Math.random() < dt * 14 * fx.healing) bit({ x: Math.random() * W, y: H + 2 * u, vy: -(16 + Math.random() * 20) * u, vx: (Math.random() - .5) * 4 * u, s: .5 + Math.random() * 1.1, life: 2 + Math.random() * 1.4 });
    }
    if (fx.jump > 0) { fx.jump = Math.max(0, fx.jump - dt / .8); const a = ease(fx.jump) * (calm.matches || opts.flash !== 'full' ? .25 : .8), g = cx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.hypot(W, H) * .55); g.addColorStop(0, rgba('#e6f9ff', a)); g.addColorStop(.3, rgba(C.accent, a * .6)); g.addColorStop(1, rgba(C.accent, 0)); cx.fillStyle = g; cx.fillRect(0, 0, W, H); }
    for (const s of fx.shock) { s.t += dt; const p = clamp(s.t / s.life, 0, 1), q = 1 - (1 - p) ** 3, r = (s.r0 + (s.r1 - s.r0) * q) * u, a = (1 - p) ** 1.4; if (calm.matches) continue; cx.save(); cx.translate(L.cx, L.cy + (s.y || 0) * u); if (s.flat) cx.scale(1, .24); for (const [w, k] of [[(s.w || .9) * 4, .16], [s.w || .9, .85]]) { cx.strokeStyle = rgba(s.c, a * k); cx.lineWidth = w * u; cx.beginPath(); cx.arc(0, 0, Math.max(0, r), 0, TAU); cx.stroke(); } cx.restore(); }
    fx.shock = fx.shock.filter(s => s.t < s.life);
    for (const b of fx.bits) { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; const p = b.t / b.life; if (p < 1) icon(b.k, b.x, b.y, b.s * u, b.c, .75 * Math.min(1, p * 6) * (1 - p), (b.spin || 0) * b.t); }
    fx.bits = fx.bits.filter(b => b.t < b.life); return;
  }
  // the signs, in a row under the title, or out of the way of what is there
  const now = Date.now(), list = fx.chips.filter(c => c.until > now - 400), max = tall ? 2 : 3; fx.chips = list; const row = list.slice(-max), h = 4.2 * u, y = above ? (tall ? above * u : L.b - 6 * u) : L.stack ? 14 * u : 8.6 * u;
  const width = c => { const size = Math.max(2 * u, least); cx.font = `700 ${size}px Oxanium, sans-serif`; cx.letterSpacing = .1 * size + 'px'; const w = cx.measureText(c.text.toUpperCase()).width + (c.more ? cx.measureText(c.more).width + 1.6 * u : 0); cx.letterSpacing = '0px'; return w + 7.4 * u; };
  const ws = row.map(width), most = Math.min(VW - 6 * u, 80 * u); while (ws.length > 1 && ws.reduce((a, b) => a + b, 0) + (ws.length - 1) * 1.6 * u > most) { ws.shift(); row.shift(); } const total = ws.reduce((a, b) => a + b, 0) + (row.length - 1) * 1.6 * u; let x = L.cx - total / 2;
  row.forEach((c, i) => {
    c.t += dt; const a = Math.min(ease(c.t / .22), ease((c.until + 400 - now) / 400)), w = ws[i], cut = 1.2 * u, slide = calm.matches ? 0 : (1 - ease(c.t / .22)) * 2 * u; c.x = c.x === undefined || calm.matches ? x : c.x + (x - c.x) * (1 - Math.exp(-dt * 14)); const X = c.x, Y = y - slide; cx.save(); cx.globalAlpha = a;
    cx.beginPath(); cx.moveTo(X, Y); cx.lineTo(X + w - cut, Y); cx.lineTo(X + w, Y + cut); cx.lineTo(X + w, Y + h); cx.lineTo(X + cut, Y + h); cx.lineTo(X, Y + h - cut); cx.closePath(); cx.fillStyle = rgba(C.bg, .92); cx.fill(); cx.fillStyle = rgba(c.c, .16); cx.fill(); cx.strokeStyle = rgba(c.c, .8); cx.lineWidth = .18 * u; cx.stroke();
    if (c.level !== undefined) { cx.save(); cx.clip(); cx.fillStyle = c.c; cx.fillRect(X, Y + h - .5 * u, w * clamp(c.level, 0, 1), .5 * u); cx.restore(); }
    icon(c.icon, X + 2.7 * u, Y + h / 2, (c.busy && !calm.matches ? 1.05 + .12 * Math.sin(now / 260) : 1.05) * u, c.c); const m = cap(c.text, X + 5 * u, Y + h / 2 + .1 * u, { size: 2, sp: .1, c: C.text }); if (c.more) cap(c.more, X + 5 * u + m + 1.6 * u, Y + h / 2 + .1 * u, { size: 2, sp: .1, c: c.c });
    cx.restore(); x += w + 1.6 * u;
  });
}

// ---------------------------------------------------------------- scenes

const trail = []; let topSpeed = 300, topShip = '', trip = null;
const course = () => { const h = raw(FI + 'heading'); return h === undefined ? F.NONE : String(Math.round(h) % 360).padStart(3, '0'); };
function speedNumber(x, y, size) {
  const [s, un] = show(FI + 'speed'), v = glide('spd', val(FI + 'speed'), 12), d = fields.get(FI + 'speed'); const t = v === undefined || Math.abs(v) > 2e5 ? s : F.text(d, v, units)[0];
  txt(t, x, y, size, { al: 'center', w: 700, glow: 1.6 }); cap(un, x, y + size * .72 * u, { al: 'center', size: 2 });
}
const S = {};
S.flight = {
  title: () => raw(VS + 'flight.state.is_landed') ? 'Landed' : 'Flight',
  back() { const c = glide('ca', F.climbAngle(frame || {}) ?? 0, 5), v = Math.min(raw(FI + 'speed') || 0, 3000), alt = raw(FI + 'altitude'); const b = glide('boosting', raw(FI + 'boost.engaged') ? 1 : 0, 5) || 0; space(.004 + v / 30000 + .1 * b, .07 * b, 0, b > .3 ? C.good : C.text); if (alt !== undefined) terrain(c, v, raw(FI + 'radar_altitude') || alt); },
  draw(t) {
    const x = L.cx, y = L.cy, r = 25 * u, v = val(FI + 'speed') || 0, name = raw(VS + 'name') || '';
    if (name !== topShip) { topShip = name; topSpeed = 300; } if (v < 5000) topSpeed = Math.max(topSpeed, Math.ceil(v * 1.05 / 100) * 100);
    const g = cx.createRadialGradient(x, y, 0, x, y, r * 1.15); g.addColorStop(0, rgba(C.bg, .92)); g.addColorStop(.85, rgba(C.bg, .7)); g.addColorStop(1, rgba(C.bg, 0)); cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * 1.15, 0, TAU); cx.fill();
    const bk = glide('boosting', raw(FI + 'boost.engaged') ? 1 : 0, 5) || 0; if (bk > .02) { const q = cx.createRadialGradient(x, y, r * .8, x, y, r * 1.5); q.addColorStop(0, rgba(C.good, 0)); q.addColorStop(.35, rgba(C.good, .3 * bk)); q.addColorStop(1, rgba(C.good, 0)); cx.fillStyle = q; cx.fillRect(x - r * 1.5, y - r * 1.5, r * 3, r * 3); }
    ring(x, y, r, -.36, .72, (glide('spd', v, 12) || 0) / topSpeed, 72, 3 + bk, bk > .5 ? C.good : C.accent); orbit(x, y, r * 1.1, t, bk > .5 ? C.good : C.accent);
    ring(x, y, r * .87, -.36, .345, glide('boost', val(FI + 'boost.reserves')) || 0, 30, 1.1, ink(tone(FI + 'boost.reserves')) || C.good); ring(x, y, r * .87, .36, -.345, glide('h2', val(FI + 'hydrogen_fuel')) || 0, 30, 1.1, ink(tone(FI + 'hydrogen_fuel')) || C.good); if (rising('h2')) shine(x, y, r * .87, .36, -.345, val(FI + 'hydrogen_fuel') || 0, 1.1, t);
    speedNumber(x, y - 1.5 * u, 13); cap('Heading ' + course(), x, y - r * .55, { al: 'center', c: C.dim });
    cap('Boost', x - r * .58, y + r * .72, { al: 'center', size: 1.4, c: C.dim }); cap('Fuel', x + r * .58, y + r * .72, { al: 'center', size: 1.4, c: C.dim });
    if (raw(FI + 'boost.engaged')) cap('Boosting', x, y + r * .62, { al: 'center', size: 2.2, c: C.good, glow: 1, gc: C.good });
    // left: ship. right: height, climb, G
    head('Shields and hull', L.xl, L.yc, L.col); const sr = Math.min(13.5 * u, L.col * .36); ship(L.xl + L.col / 2, L.yc + 19.5 * u, sr, false);
    txt(both(VS + 'health'), L.xl + 1 * u, L.yc + 38.5 * u, 4, { w: 700, c: ink(tone(VS + 'health')) }); cap('Hull', L.xl + 1 * u, L.yc + 42.5 * u, { size: 1.5, c: C.dim }); const nav = raw(VS + 'master_mode.mode') === 'NAVIGATION'; txt(nav ? 'OFF' : both(VS + 'shields.level'), L.xl + L.col - 1 * u, L.yc + 38.5 * u, 4, { al: 'right', w: 700, c: nav ? C.dim : ink(tone(VS + 'shields.level')) }); cap('Shields', L.xl + L.col - 1 * u, L.yc + 42.5 * u, { al: 'right', size: 1.5, c: C.dim });
    const rad = raw(FI + 'radar_altitude'), sea = raw(FI + 'altitude'), out = sea === undefined, low = rad !== undefined && !out && rad < 2000, id = FI + (out ? 'g_meter' : low ? 'radar_altitude' : 'altitude'), key = out ? 'g' : 'a', xr = L.xr, w = L.col;
    head(low ? 'Above ground' : out ? 'G force' : 'Altitude', xr, L.yc, w); const [q, qu] = show(id), m = txt(q, xr, L.yc + 7 * u, 8, { w: 700, fit: w * .8 }); if (qu) txt(qu, xr + m + 1.5 * u, L.yc + 8.6 * u, 3, { c: C.accent });
    const pts = trail.filter(p => p[key] !== null), gy = L.yc + 13 * u, gh = 11 * u;
    if (pts.length > 2) { let lo = Infinity, hi = -Infinity; for (const p of pts) { lo = Math.min(lo, p[key]); hi = Math.max(hi, p[key]); } const sp = Math.max(out ? 2 : 20, hi - lo), now = trail[trail.length - 1].t, X = p => xr + w * (1 - (now - p.t) / 60000), Y = p => gy + gh - (p[key] - lo) / sp * gh;
      cx.beginPath(); cx.moveTo(X(pts[0]), gy + gh); for (const p of pts) cx.lineTo(X(p), Y(p)); cx.lineTo(X(pts[pts.length - 1]), gy + gh); const g2 = cx.createLinearGradient(0, gy, 0, gy + gh); g2.addColorStop(0, rgba(C.accent, .35)); g2.addColorStop(1, rgba(C.accent, 0)); cx.fillStyle = g2; cx.fill(); line(pts.map(p => [X(p), Y(p)]), C.accent, .25); }
    line([[xr, gy + gh], [xr + w, gy + gh]], rgba(C.accent, .25), .1); cap('Last minute', xr, gy + gh + 1.8 * u, { size: 1.2, c: C.dim });
    let yy = gy + gh + 6.5 * u; if (!out) { yy = pair('Climb', both(FI + 'vertical_speed_indicator'), xr, yy, w); yy = pair('G force', both(FI + 'g_meter'), xr, yy, w, ink(tone(FI + 'g_meter'))); } else yy = pair('Peak G', F.num(raw(FI + 'g_meter.max') || 0, 1) + ' G', xr, yy, w); yy = pair('Quantum fuel', both(FI + 'quantum_fuel'), xr, yy, w, ink(tone(FI + 'quantum_fuel'))); pair('Mode', both(VS + 'master_mode.mode') + (raw(VS + 'master_mode.spooled') === false ? ', spooling' : ''), xr, yy, w);
  },
};
S.combat = {
  title: () => 'Combat', back() { space(.012 + Math.min(raw(FI + 'speed') || 0, 2000) / 20000, 0); const g = cx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, 60 * u); g.addColorStop(0, rgba(C.accent, .1)); g.addColorStop(1, rgba(C.accent, 0)); cx.fillStyle = g; cx.fillRect(0, 0, W, H); },
  draw(t) {
    orbit(L.cx, L.cy, 27 * 1.13 * u, t, C.accent, .16); ship(L.cx, L.cy, 27 * u, true); txt(both(VS + 'health'), L.cx, L.cy + 3.4 * u, 6.4, { al: 'center', w: 700, f: 'Titillium', c: ink(tone(VS + 'health')) }); cap('Hull', L.cx, L.cy + 7.4 * u, { al: 'center', size: 1.4, c: C.dim });
    const x = L.xl, w = L.col, ws = raw('weapons.weapons') || []; head(raw('weapons.preset_name') || 'Weapons', x, L.yc, w); let y = L.yc + 5 * u;
    for (const g of ws.slice(0, 7)) { const c = !g.is_powered ? C.dim : g.ready_to_fire ? C.good : C.warn; cx.fillStyle = c; cx.beginPath(); cx.moveTo(x + .6 * u, y - 1.3 * u); cx.lineTo(x + 1.5 * u, y - 1.3 * u); cx.lineTo(x + .9 * u, y + 1.3 * u); cx.lineTo(x, y + 1.3 * u); cx.fill(); cx.globalAlpha *= g.contained_in_preset ? 1 : .5; txt(g.name, x + 3 * u, y - .1 * u, 2.1, { fit: w * .62 }); txt(!g.is_powered ? 'OFF' : g.ready_to_fire ? 'READY' : 'WAIT', x + w, y, 1.9, { al: 'right', w: 700, c }); if (!g.contained_in_preset) cx.globalAlpha /= .5; y += 4.4 * u; }
    if (!ws.length) txt('No weapon controls', x, y, 2.1, { c: C.dim }); if (ws.length > 7) txt(`and ${ws.length - 7} more`, x, y, 1.8, { c: C.dim });
    const xr = L.xr; head('Countermeasures', xr, L.yc, w); const big = (id, l, px) => { txt(show(id)[0], px, L.yc + 8.5 * u, 10, { w: 700, fit: w * .45, c: val(id) === 0 ? C.bad : C.text }); cap(l, px, L.yc + 14.6 * u, { size: 1.5, c: C.dim }); }; big('x.decoys', 'Decoys', xr); big('x.noise', 'Noise', xr + w * .55);
    y = L.yc + 21 * u; head('Energy', xr, y, w); y += 5 * u; y = meter('Boost', FI + 'boost.reserves', xr, y, w); y = meter('Hydrogen', FI + 'hydrogen_fuel', xr, y, w); pair('G force', both(FI + 'g_meter'), xr, y + .5 * u, w, ink(tone(FI + 'g_meter')));
    if (!tall || ws.length < 4) { const sy = tall ? L.yc + 32 * u : L.b - 8 * u, [s, un] = show(FI + 'speed'), m = txt(s, x, sy, 8, { w: 700, fit: w * .7 }); cap(un, x + m + 1.5 * u, sy + 1.6 * u, { size: 1.7 }); if (!tall) cap('Speed', x, sy + 5.6 * u, { size: 1.5, c: C.dim }); }
  },
};
S.quantum = {
  title: () => ({ ALIGNING: 'Aligning', TRAVELING: 'Quantum travel', COOLDOWN: 'Drive cooling' }[raw(VS + 'quantum_travel.state')] || 'Quantum drive'),
  back(t) { const go = raw(VS + 'quantum_travel.state') === 'TRAVELING', k = glide('warp', go ? 1 : 0, 2.2) || 0; const g = cx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.max(W, H) * .6); g.addColorStop(0, rgba(C.accent, .1 + .2 * k)); g.addColorStop(.4, rgba(C.target, .07 * k)); g.addColorStop(1, rgba(C.accent, 0)); cx.fillStyle = g; cx.fillRect(0, 0, W, H); space(.01 + 1.1 * k, .4 * k, 0, k > .3 ? C.accent : C.text); tunnel(k, t); },
  draw(t) {
    const q = raw(VS + 'quantum_travel') || {}, x = L.cx, y = L.cy, go = q.state === 'TRAVELING', dest = q.destination?.display_name || q.destination?.id, wd = Math.min(VW * .86, 130 * u);
    const g = cx.createRadialGradient(x, y, 0, x, y, 44 * u); g.addColorStop(0, rgba(C.bg, .82)); g.addColorStop(.6, rgba(C.bg, .5)); g.addColorStop(1, rgba(C.bg, 0)); cx.fillStyle = g; cx.fillRect(x - 50 * u, y - 50 * u, 100 * u, 100 * u);
    if (go) {
      cap('Destination', x, y - 27 * u, { al: 'center', size: 1.8, c: C.dim }); txt(dest || 'Unknown', x, y - 21 * u, 8, { al: 'center', w: 700, c: C.target, glow: 2.2, gc: C.target, fit: wd, min: .45 });
      const e = val(VS + 'quantum_travel.eta_seconds'); cap(e === undefined ? 'Arriving' : 'Arrival in', x, y - 11 * u, { al: 'center', size: 2 }); if (e !== undefined) { const near = e <= 5 && !calm.matches, k = near ? Math.exp(-(Date.now() % 1000) / 220) : 0; txt(F.duration(e), x, y + 2.5 * u, 25 + 2.2 * k, { al: 'center', w: 700, glow: 3.5 + 3 * k, c: e <= 5 ? C.target : C.text, gc: e <= 5 ? C.target : C.accent, fit: wd * 1.1 }); }
      const rem = q.remaining_distance_m; if (rem !== undefined && (!trip || rem > trip.total)) trip = { total: rem, from: trip?.from || '' };
      const p = glide('trip', trip && rem !== undefined ? 1 - rem / trip.total : 1, 6) ?? 0, bw = Math.min(VW * .8, 110 * u), x0 = x - bw / 2, yy = y + 21 * u, n = 90;
      cx.fillStyle = rgba(C.accent, .16); cx.beginPath(); for (let i = Math.round(p * n); i < n; i++) cx.rect(x0 + i * bw / n, yy, bw / n * .6, 1.5 * u); cx.fill(); cx.fillStyle = C.accent; cx.beginPath(); for (let i = 0; i < Math.round(p * n); i++) cx.rect(x0 + i * bw / n, yy, bw / n * .6, 1.5 * u); cx.fill();
      const px = x0 + p * bw; cx.fillStyle = C.text; cx.shadowColor = C.accent; cx.shadowBlur = 2 * u; cx.beginPath(); cx.moveTo(px + 2 * u, yy + .75 * u); cx.lineTo(px - 1.4 * u, yy - 1.2 * u); cx.lineTo(px - .4 * u, yy + .75 * u); cx.lineTo(px - 1.4 * u, yy + 2.7 * u); cx.fill(); cx.shadowBlur = 0;
      const dw = txt(both(VS + 'quantum_travel.remaining_distance_m'), x, yy + (tall ? 11 : 5.6) * u, 4, { al: 'center', w: 700 }), side = tall ? bw / 2 - 2 * u : (bw - dw) / 2 - 3 * u; cap(trip?.from || 'Start', x0, yy + 5 * u, { size: 1.5, c: C.dim, fit: side }); cap(dest || '', x0 + bw, yy + 5 * u, { al: 'right', size: 1.5, c: C.target, fit: side });
      if (!tall) { txt(both(FI + 'speed'), x0, yy - 4 * u, 2.6, { w: 700 }); txt('Quantum fuel ' + both(FI + 'quantum_fuel'), x0 + bw, yy - 4 * u, 2.6, { al: 'right', w: 700, c: ink(tone(FI + 'quantum_fuel')) }); }
    } else {
      const s = glide('spool', q.spool_ratio) || 0, c = glide('cal', q.calibration_ratio) || 0, r = 25 * u, lock = c > .985 && s > .985, turn = calm.matches ? 0 : (1 - c) * (t / 9000 % 1);
      orbit(x, y, r * 1.12, t, lock ? C.good : C.accent, lock ? .2 : .1); ring(x, y, r, 0, 1, s, 100, 2.4, C.accent); ring(x, y, r * .86, turn, 1, c, 60, 1.6, lock ? C.good : C.target);
      for (let i = 0; i < 4; i++) { const a = (i / 4 + .125) * TAU, k = r * (1.42 - .3 * c); cx.save(); cx.translate(x + k * Math.cos(a), y + k * Math.sin(a)); cx.rotate(a + Math.PI); cx.strokeStyle = lock ? C.good : C.target; cx.lineWidth = .4 * u; cx.beginPath(); cx.moveTo(0, -2 * u); cx.lineTo(2.4 * u, 0); cx.lineTo(0, 2 * u); cx.stroke(); cx.restore(); }
      cap(lock ? 'Ready to jump' : q.state === 'ALIGNING' ? 'Aligning to' : q.state === 'COOLDOWN' ? 'Drive cooling' : 'Destination', x, y - 9 * u, { al: 'center', size: 1.8, c: lock ? C.good : C.dim }); txt(dest || (q.state === 'COOLDOWN' ? 'Stand by' : 'No route'), x, y - 2 * u, 6, { al: 'center', w: 700, c: dest ? C.target : C.dim, glow: dest ? 1.6 : 0, gc: C.target, fit: r * 1.44, min: .42 });
      txt(both(VS + 'quantum_travel.calibration_ratio'), x, y + 6.5 * u, 6, { al: 'center', w: 700 }); cap('Calibration', x, y + 11 * u, { al: 'center', size: 1.4, c: C.dim });
      head('Quantum drive', L.xl, L.yc, L.col); let yy = L.yc + 5 * u; yy = meter('Spool', VS + 'quantum_travel.spool_ratio', L.xl, yy, L.col); yy = meter('Calibration', VS + 'quantum_travel.calibration_ratio', L.xl, yy, L.col); meter('Quantum fuel', FI + 'quantum_fuel', L.xl, yy, L.col);
      head('Ship', L.xr, L.yc, L.col); yy = L.yc + 5 * u; yy = pair('Speed', both(FI + 'speed'), L.xr, yy, L.col); yy = pair('Mode', both(VS + 'master_mode.mode'), L.xr, yy, L.col); yy = pair('Hull', both(VS + 'health'), L.xr, yy, L.col, ink(tone(VS + 'health'))); pair('Hydrogen', both(FI + 'hydrogen_fuel'), L.xr, yy, L.col, ink(tone(FI + 'hydrogen_fuel')));
    }
  },
};
S.landing = {
  title: () => (raw(FI + 'vertical_speed_indicator') || 0) > 1 ? 'Lift-off' : 'Landing', back() { S.flight.back(); },
  draw(t) {
    const x = L.cx, y = L.cy, rad = raw(FI + 'radar_altitude'), h = glide('rad', rad) ?? 0, v = raw(FI + 'vertical_speed_indicator') || 0, fast = v < -8 && h < 80, col = fast ? C.bad : v < -4 && h < 60 ? C.warn : C.accent, r = 25 * u, k = clamp(h / 200, 0, 1);
    const g = cx.createRadialGradient(x, y, 0, x, y, r * 1.2); g.addColorStop(0, rgba(C.bg, .9)); g.addColorStop(1, rgba(C.bg, 0)); cx.fillStyle = g; cx.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6);
    orbit(x, y, r * 1.12, t, col); ring(x, y, r, 0, 1, 1 - k, 96, 2.6, col); circle(x, y, r * .6, rgba(C.accent, .3), .15, [1, 1]); const q = r * (.6 + .32 * k);
    for (let i = 0; i < 4; i++) { const a = (i / 4 + .125) * TAU, px = x + q * Math.cos(a), py = y + q * Math.sin(a), sx = Math.sign(Math.cos(a)), sy = Math.sign(Math.sin(a)); line([[px - sx * 4 * u, py], [px, py], [px, py - sy * 4 * u]], col, .45); }
    const [s, un] = show(FI + 'radar_altitude'); cap('Above ground', x, y - 14.8 * u, { al: 'center', c: C.dim }); txt(s, x, y - .5 * u, 13, { al: 'center', w: 700, glow: 1.8, gc: col, c: fast ? C.bad : C.text, fit: r * 1.15 }); cap(un, x, y + 8 * u, { al: 'center', size: 2 });
    head('Approach', L.xl, L.yc, L.col); let yy = L.yc + 5 * u; yy = pair(v < 0 ? 'Sinking' : 'Climbing', both(FI + 'vertical_speed_indicator'), L.xl, yy, L.col, fast ? C.bad : undefined); yy = pair('Speed', both(FI + 'speed'), L.xl, yy, L.col); yy = pair('Heading', course(), L.xl, yy, L.col); pair('Gravity', both('actor.vitals.gravity'), L.xl, yy, L.col);
    head('Ship', L.xr, L.yc, L.col); yy = L.yc + 5 * u; const word = id => [both(id), ink(tone(id))]; for (const [l, id] of [['Gear', VS + 'flight.state.gear'], ['VTOL', VS + 'flight.state.vtol'], ['Doors', VS + 'doors.open_state'], ['Lights', VS + 'lights_enabled'], ['Proximity', VS + 'annunciators.prox']]) { const [a, c] = word(id); yy = pair(l, a, L.xr, yy, L.col, c); }
    if (fast) cap('Sink rate', x, y + r * 1.25, { al: 'center', size: 3, c: C.bad, glow: 1.5, gc: C.bad });
  },
};
let beat = 0; const ecg = [];
S.foot = {
  title: () => raw('actor.state.locomotion') === 'EVA' ? 'EVA' : 'On foot',
  back() { const eva = raw('actor.state.locomotion') === 'EVA'; space(eva ? .006 : .002, 0); if (!eva) { const g = cx.createLinearGradient(0, H * .5, 0, H); g.addColorStop(0, rgba(C.accent, 0)); g.addColorStop(1, rgba(C.accent, .12)); cx.fillStyle = g; cx.fillRect(0, 0, W, H); } },
  draw(t) {
    const x = L.cx, y = tall ? L.cy : L.cy - 3.5 * u, r = 19.5 * u, bpm = raw('actor.vitals.heart_rate') || 0, tHr = tone('actor.vitals.heart_rate'), col = ink(tHr) || C.accent;
    const arcs = [['health', 'Health', -.24, .23], ['oxygen', 'Oxygen', .01, .23], ['hunger', 'Food', .26, .23], ['thirst', 'Water', .51, .23]]; // a quarter each
    const cg = cx.createRadialGradient(x, y, 0, x, y, r * 1.1); cg.addColorStop(0, rgba(C.bg, .8)); cg.addColorStop(1, rgba(C.bg, 0)); cx.fillStyle = cg; cx.fillRect(x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4); orbit(x, y, r * 1.14, t, col);
    for (const [k, l, a, s] of arcs) { const id = 'actor.vitals.' + k, d = fields.get(id), v = d ? F.scalar(d, val(id), units) : undefined, m = d ? F.maxOf(d, val(id), units) : 100; ring(x, y, r, a, s, glide('v' + k, v === undefined ? undefined : v / m) || 0, 24, 2.6, ink(tone(id)) || C.good); if (rising(k)) shine(x, y, r, a, s, (v || 0) / m, 2.6, t); const q = (a + s / 2 - .25) * TAU, right = Math.cos(q) > 0, al = right ? 'left' : 'right', px = x + (right ? 1 : -1) * r * .98, py = y + Math.sign(Math.sin(q)) * r * .86; txt(both(id), px, py - 1.2 * u, 3.6, { al, w: 700, c: ink(tone(id)) }); cap(l, px, py + 1.9 * u, { al, size: 1.4, c: C.dim }); }
    const pulse = Math.exp(-beat * 5); txt(bpm ? String(Math.round(bpm)) : F.NONE, x, y - 1.5 * u, 12 + (calm.matches ? 0 : .7 * pulse), { al: 'center', w: 700, glow: 1 + 2 * pulse, gc: col, c: ink(tHr) }); cap('Heart rate', x, y + 7.5 * u, { al: 'center', c: C.dim });
    // the trace is drawn from the heart rate; the game sends no waveform
    const wv = p => { const b = (c, w, h) => h * Math.exp(-(((p - c) / w) ** 2)); return b(.16, .03, .13) - b(.255, .011, .16) + b(.28, .013, 1) - b(.31, .013, .28) + b(.5, .05, .24); };
    const max = 600, step = bpm / 60 * dt; if (!ecg.length) for (let i = max; i > 0; i--) ecg.push(bpm ? wv(((beat - bpm / 60 / 120 * i) % 1 + 1) % 1) : 0); // starts full, not empty
    for (let i = 1; i <= 4; i++) ecg.push(bpm ? wv((beat + step * i / 4) % 1) : 0); beat = (beat + step) % 1; if (ecg.length > max) ecg.splice(0, ecg.length - max);
    const ey = tall ? L.cy + 34 * u : L.b - 2.5 * u, ew = tall ? VW - 10 * u : L.hr - L.hl - L.col - 12 * u, ex = x - ew / 2; cx.lineJoin = 'round'; const g = cx.createLinearGradient(ex, 0, ex + ew, 0); g.addColorStop(0, rgba(col, 0)); g.addColorStop(1, col); line(ecg.map((v, i) => [ex + ew - (ecg.length - i) / max * ew, ey - v * 6.5 * u]), g, .32);
    head('Surroundings', L.xl, L.yc, L.col); let yy = L.yc + 5 * u; for (const [l, id] of [['Air', 'actor.environment.breathable_atmosphere'], ['Outside', 'actor.environment.external_temperature'], ['Pressure', 'actor.vitals.pressure'], ['Gravity', 'actor.vitals.gravity'], ['Radiation', 'actor.environment.ambient_radiation_rate'], ['Body', 'actor.vitals.body_temperature']]) { const c = tone(id); yy = pair(l, both(id), L.xl, yy, L.col, ink(c === 'on' ? '' : c)); }
    head('Status', L.xr, L.yc, L.col); yy = L.yc + 5 * u; for (const [l, id] of [['Player', 'actor.state.player_name'], ['Balance', 'actor.state.uec_balance'], ['CrimeStat', 'actor.state.crime_stat'], ['Law', 'actor.state.location.jurisdiction.display_name'], ['Condition', 'actor.vitals.intoxication_level']]) { const c = tone(id); yy = pair(l, both(id), L.xr, yy, L.col, ink(c)); }
  },
};
S.standby = {
  title: () => '', back() { space(.006, 0); },
  draw(t) {
    const x = L.cx, y = L.cy, r = 25 * u, a = calm.matches ? 0 : t / 30000 % 1; ring(x, y, r, a, 1, .32, 90, 1.6, C.accent); ring(x, y, r * .88, -a * 1.6, -1, .18, 60, .8, C.target); circle(x, y, r * 1.12, rgba(C.accent, .2), .1);
    txt(new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }), x, y - 1 * u, 12, { al: 'center', w: 700, glow: 2 }); cap(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), x, y + 8 * u, { al: 'center', size: 1.6, c: C.dim });
    const st = raw('game.state'); cap(frame ? (st === 'LOADING' ? 'Loading' : st === 'FRONT_END' ? 'Main menu' : 'Standing by') : ({ offline: 'Waiting for Star Citizen', passphrase: 'Passphrase needed', waiting: 'Connected', lost: 'Repeater is not running' }[status.state] || 'Connecting'), x, y + r * 1.32, { al: 'center', size: 2.6 });
    if (!frame) wrap(status.state === 'offline' ? 'Open the dashboard for setup help or the demo flight.' : status.message || '', x, y + r * 1.32 + 5 * u, 2, Math.min(VW * .8, 90 * u), 2, { al: 'center', c: C.dim });
  },
};

// ---------------------------------------------------------------- what is always there

let was = '', wasAt = 0;
function decode(s) { // a new title is found letter by letter
  if (s !== was) { was = s; wasAt = Date.now(); } const p = (Date.now() - wasAt) / 480; if (p >= 1 || calm.matches) return s;
  return [...s].map((c, i) => c === ' ' || i / s.length < p ? c : 'AEHKNRSTXZ0145789'[Math.random() * 17 | 0]).join('');
}
function chrome(title) {
  const m = L.m, y = 6 * u, c = rgba(C.accent, .55), k = 5 * u, e = 2 * u, clock = new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  if (!cockpit) for (const [x, yy, sx, sy] of [[e, e, 1, 1], [W - e, e, -1, 1], [e, H - e, 1, -1], [W - e, H - e, -1, -1]]) line([[x + sx * k, yy], [x, yy], [x, yy + sy * k]], c, .25);
  if (!title) return;
  const tw = cap(decode(title), L.cx, y, { al: 'center', size: 2.4, sp: .35 }), wing = tall ? 7 : 9; for (const s of [-1, 1]) { const x = L.cx + s * (tw / 2 + 3 * u); line([[x, y], [x + s * wing * u, y], [x + s * (wing + 2) * u, y - 2 * u]], c, .2); }
  const name = raw(VS + 'name') || (raw('actor.state.locomotion') === 'SEATED' ? raw('actor.state.seat_name') : ''), mk = raw(VS + 'manufacturer'), room = L.cx - tw / 2 - (wing + 7) * u - m;
  if (L.stack) { if (name) txt(name, L.cx, y + 4.6 * u, 2.3, { al: 'center', c: C.dim, fit: L.mr - m }); }
  else if (name) { txt(name, m, y + .4 * u, 2.7, { w: 700, fit: room }); if (mk) cap(mk, m, y + 4 * u, { size: 1.3, c: C.dim, fit: Math.min(room, L.cx - 42 * u - m) }); }
  txt(clock, L.mr, y + .4 * u, 2.7, { al: 'right', w: 700 }); if (!L.stack && status.demo) cap('Demo flight', L.mr, y + 4 * u, { al: 'right', size: 1.3, c: C.warn });
  // bottom: contract and place. Side by side, or one above the other on a phone
  const d = raw('actor.state.tracked_contract.details'), h = (raw('actor.state.location.hierarchy') || []).map(p => p.display_name || p.id), arm = raw('actor.state.location.armistice_zone'), has = d && d.title;
  const by = H - 8.4 * u, aw = arm ? cap('Armistice zone', L.stack ? L.mr : L.cx, by + (L.stack ? 1.9 : tall ? 1 : .4) * u, { al: L.stack ? 'right' : 'center', size: 1.6, c: C.good }) : 0, cy = L.stack ? by - 9 * u : by, all = L.mr - m, half = L.stack ? all : arm ? (all - aw) / 2 - 3 * u : all * .6 - 2 * u, rest = L.stack ? all - (arm ? aw + 3 * u : 0) : arm ? half : all - half - 4 * u;
  line([[m, (has ? cy : by) - 4.2 * u], [L.mr, (has ? cy : by) - 4.2 * u]], rgba(C.accent, .2), .1);
  if (has) { const left = both('x.contractleft'), lw = left === F.NONE ? 0 : 17 * u, w = cap(d.title, m, cy - 1.6 * u, { size: 1.4, fit: half - lw }); if (lw) cap(left + ' left', m + w + 2 * u, cy - 1.6 * u, { size: 1.4, c: ink(tone('x.contractleft')) || C.text }); txt((d.objectives_total ? `${d.objectives_completed} of ${d.objectives_total}: ` : '') + (d.current_objective?.text || (d.objectives_total && d.objectives_completed >= d.objectives_total ? 'All objectives done' : '')), m, cy + 1.9 * u, 2.3, { w: 700, fit: half, min: .85 }); }
  if (h.length) { const al = L.stack ? 'left' : 'right', x = L.stack ? m : L.mr; cap(h.slice(0, -1).reverse().join(', ') || 'Location', x, by - 1.6 * u, { al, size: 1.4, c: C.dim, fit: rest }); txt(h[h.length - 1], x, by + 1.9 * u, 2.6, { al, w: 700, fit: rest, min: .8 }); }
}

// ---------------------------------------------------------------- announcements: short news, one at a time

const news = [], seen = {};
const announce = (kicker, text, c) => { if (opts.news && news.length < 5) news.push({ kicker, text, c, t: 0 }); };
function watch(k, v, fn, settle = 0) {
  const s = seen[k] ||= { v, next: v, at: 0 }; if (v !== s.next) { s.next = v; s.at = Date.now(); }
  if (s.next !== s.v && Date.now() - s.at >= settle) { const old = s.v; s.v = s.next; if (old !== undefined && s.v !== undefined) fn(s.v, old); }
}
function watchNews() {
  const st = raw('actor.state'); if (!st) return; const h = st.location?.hierarchy || [], d = st.tracked_contract?.details;
  const q = raw(VS + 'quantum_travel.state'), dst = raw(VS + 'quantum_travel.destination.display_name');
  if (q === 'TRAVELING') { if (!trip) trip = { total: 0, from: h.length ? h[h.length - 1].display_name : '' }; if (dst) trip.dest = dst; }
  watch('q', q, (n, o) => { if (o === 'TRAVELING') { announce('Quantum travel complete', trip?.dest || 'Arrived', C.target); trip = null; seen.place && (seen.place.at = Date.now() + 5000); } });
  watch('place', h.length ? h[h.length - 1].display_name : undefined, n => { if (q !== 'TRAVELING') announce('Now at', n); }, 1500);
  watch('arm', st.location ? !!st.location.armistice_zone : undefined, n => announce('Armistice zone', n ? 'Weapons are locked' : 'You are leaving it', n ? C.good : C.warn), 1000);
  watch('crime', st.crime_stat, (n, o) => announce('CrimeStat', n > o ? `Raised to ${n}` : n ? `Lowered to ${n}` : 'Cleared', n > o ? C.bad : C.good), 500);
  if (!opts.hide) watch('uec', st.uec_balance || undefined, (n, o) => announce(n > o ? 'Received' : 'Spent', F.num(Math.abs(n - o), 0) + ' aUEC', n > o ? C.good : C.warn), 1200);
  watch('contract', d ? d.contract_id + '|' + d.title : 'none', n => { if (n !== 'none') announce('Tracking', d.title); }, 800);
  if (d) watch('step' + d.contract_id, d.objectives_completed, (n, o) => { if (n > o) announce(n >= d.objectives_total ? 'Contract complete' : `Objective ${n} of ${d.objectives_total} done`, n >= d.objectives_total ? d.title : d.current_objective?.text || d.title, C.good); }, 300);
}
function drawNews() {
  const n = news[0]; if (!n) return; n.t += dt; const D = 4.2, a = ease(Math.min(n.t / .35, (D - n.t) / .5)); if (n.t >= D) { news.shift(); return; }
  const w = Math.min(VW * .92, 72 * u), h = 13 * u, x = L.cx - w / 2, y = tall ? 12 * u : 11 * u, open = calm.matches ? 1 : ease(n.t / .35), c = n.c || C.accent; cx.save(); cx.globalAlpha = a; cx.beginPath(); cx.rect(L.cx - w / 2 * open, y - 2 * u, w * open, h + 4 * u); cx.clip();
  const cut = 2.4 * u; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + w - cut, y); cx.lineTo(x + w, y + cut); cx.lineTo(x + w, y + h); cx.lineTo(x + cut, y + h); cx.lineTo(x, y + h - cut); cx.closePath(); cx.fillStyle = rgba(C.bg, .93); cx.fill(); cx.fillStyle = rgba(c, .13); cx.fill(); cx.strokeStyle = rgba(c, .7); cx.lineWidth = .2 * u; cx.stroke(); cx.fillStyle = c; cx.fillRect(x, y, w * .16, .5 * u); cx.fillRect(x + w * .84, y + h - .5 * u, w * .16, .5 * u);
  cap(n.kicker, L.cx, y + 3.5 * u, { al: 'center', size: 1.7, c }); txt(n.text, L.cx, y + 8.3 * u, 4.6, { al: 'center', w: 700, fit: w - 8 * u, min: .55 }); cx.restore();
}

// ---------------------------------------------------------------- alerts

const active = new Map(); let testUntil = 0, dead = null, audio = null;
const TEST = { id: 'test', field: VS + 'annunciators.misl', text: 'Missile incoming', level: 'bad', sound: true, full: true };
function runAlerts() {
  const now = Date.now(), list = now < testUntil ? [TEST, ...alerts] : alerts;
  for (const a of list) {
    const on = a.id === 'test' || a.on && frame && status.state === 'live' && F.alertTrue(a, frame, fields, units), cur = active.get(a.id);
    if (on && cur) cur.seen = now; else if (on) { active.set(a.id, { a, since: now, seen: now, rang: 0 }); $('#live').textContent = a.text; }
  }
  for (const [id, x] of active) if (now - x.seen > 1500 || !list.some(a => a.id === id)) active.delete(id); // lamps blink; the alert does not
  for (const x of active.values()) if (x.a.sound && opts.sound && !x.dismissed && now - x.rang > (x.a.full ? 1300 : 8000)) { x.rang = now; ring2(x.a); }
}
function ring2(a) {
  try {
    audio ||= new AudioContext(); if (audio.state === 'suspended') { audio.resume(); return; } const t = audio.currentTime, note = (f, at, len, v) => { const o = audio.createOscillator(), g = audio.createGain(); o.type = a.full ? 'sawtooth' : 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(v, t + at + .015); g.gain.setValueAtTime(v, t + at + len - .04); g.gain.linearRampToValueAtTime(0, t + at + len); o.connect(g).connect(audio.destination); o.start(t + at); o.stop(t + at + len + .02); };
    if (a.full) for (let i = 0; i < 2; i++) { note(740, i * .5, .22, .11); note(990, i * .5 + .24, .2, .11); } else note(a.level === 'bad' ? 880 : 560, 0, .16, .18);
  } catch { /* no sound device */ }
}
addEventListener('pointerdown', () => { try { audio ||= new AudioContext(); audio.resume(); } catch { /* none */ } });
try { const ch = new BroadcastChannel('repeater'); setInterval(() => { if (opts.sound && audio?.state === 'running') ch.postMessage('display-sound'); }, 2000); } catch { /* old browser */ }

function edges(color, a) { // a glow that comes in from all four sides
  const g = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .32, W / 2, H / 2, Math.hypot(W, H) * .52); g.addColorStop(0, rgba(color, 0)); g.addColorStop(1, rgba(color, a)); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
}
function sideGlow(i, a, n) { // the side of the screen a hit came from
  const d = 16 * u, face = n === 1 ? 0 : i, v = face === 0 ? [0, 0, 0, d, 0, 0, W, d] : face === 1 ? [0, H, 0, H - d, 0, H - d, W, d] : face === 2 ? [0, 0, d, 0, 0, 0, d, H] : [W, 0, W - d, 0, W - d, 0, d, H];
  const g = cx.createLinearGradient(v[0], v[1], v[2], v[3]); g.addColorStop(0, rgba(C.bad, .6 * a)); g.addColorStop(1, rgba(C.bad, 0)); cx.fillStyle = g; cx.fillRect(v[4], v[5], v[6], v[7]);
}
function hitBorder(a) { // a red frame around the whole screen
  const w = 1.8 * u, d = 13 * u; cx.save(); cx.globalAlpha = a;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, d, 0, 0, W, d], [0, H, 0, H - d, 0, H - d, W, d], [0, 0, d, 0, 0, 0, d, H], [W, 0, W - d, 0, W - d, 0, d, H]]) {
    const g = cx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, rgba('#ff1d18', .75)); g.addColorStop(.4, rgba('#ff1d18', .22)); g.addColorStop(1, rgba('#ff1d18', 0)); cx.fillStyle = g; cx.fillRect(rx, ry, rw, rh);
  }
  cx.strokeStyle = '#ff2a24'; cx.lineWidth = w; cx.strokeRect(w / 2, w / 2, W - w, H - w); cx.restore();
}
function stripes(y, h, color, t) {
  cx.save(); cx.beginPath(); cx.rect(0, y, W, h); cx.clip(); cx.fillStyle = rgba(C.bg, .85); cx.fillRect(0, y, W, h); cx.fillStyle = color; const s = 7 * u, o = calm.matches ? 0 : t / 40 % 1 * 0 + (t * .02 * u) % (s * 2); cx.beginPath();
  for (let x = -s * 3 + o; x < W + s * 2; x += s * 2) { cx.moveTo(x, y + h); cx.lineTo(x + s, y + h); cx.lineTo(x + s + h, y); cx.lineTo(x + h, y); } cx.fill(); cx.restore();
}
// The whole screen pulses just over once a second. Three flashes a second is the limit that is safe
// for people with photosensitive epilepsy, so this must stay well below it.
const PULSE = 1.15;
function masterAlert(x, t) {
  const a = x.a, bad = a.level === 'bad', c = bad ? '#ff1d18' : '#ffa21a', wave = calm.matches ? .6 : Math.pow(.5 + .5 * Math.cos((Date.now() - x.since) / 1000 * PULSE * TAU), 1.5), dark = bad ? '#1c0202' : '#1e1202';
  cx.fillStyle = rgba(dark, .9); cx.fillRect(0, 0, W, H);
  if (opts.flash === 'full') { cx.fillStyle = rgba(c, .1 + .72 * wave); cx.fillRect(0, 0, W, H); } else if (opts.flash === 'soft') { cx.fillStyle = rgba(c, .14 + .12 * wave); cx.fillRect(0, 0, W, H); } edges(c, opts.flash === 'edge' ? .35 + .5 * wave : .55);
  const y = H * (tall ? .4 : .42), hh = 7 * u; stripes(0, hh, c, t); stripes(H - hh, hh, c, -t);
  const lit = opts.flash === 'full' ? wave : 0, fg = '#ffffff', k = 13 * u;
  cap('Master alert', L.cx, hh + 7 * u, { al: 'center', size: 3.4, sp: .5, c: fg });
  // chevrons close in on the text from both sides
  if (!tall) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const p = calm.matches ? .7 : (Date.now() / 700 + i / 3) % 1, px = L.cx + s * (VW * .5 - 4 * u - p * VW * .075), al = Math.sin(p * Math.PI); line([[px + s * 3 * u, y - 5 * u], [px, y], [px + s * 3 * u, y + 5 * u]], rgba(fg, .75 * al), .8); }
  const words = a.text.toUpperCase().split(' '); let rows = [a.text.toUpperCase()]; if (words.length > 1 && (tall || a.text.length > 12)) { let b = 1, best = 1e9; for (let i = 1; i < words.length; i++) { const m = Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length); if (m < best) { best = m; b = i; } } rows = [words.slice(0, b).join(' '), words.slice(b).join(' ')]; }
  const size = rows.length > 1 ? 17 : 22; rows.forEach((r, i) => txt(r, L.cx, y + (i - (rows.length - 1) / 2) * size * u, size, { al: 'center', w: 700, sp: .04, c: fg, glow: 3 * (1 - lit), gc: c, fit: VW * (tall ? .9 : .76), min: .3 }));
  const misl = a.field.endsWith('annunciators.misl'), cells = misl ? [['Decoys', 'x.decoys'], ['Noise', 'x.noise'], ['Shields', VS + 'shields.level'], ['Hull', VS + 'health'], ['Speed', FI + 'speed']] : [[fields.get(a.field)?.name || '', a.field]];
  const cw = Math.min((VW - 8 * u) / cells.length, 27 * u), y2 = tall ? H * .66 : H * .755; cells.forEach(([l, id], i) => { const px = L.cx + (i - (cells.length - 1) / 2) * cw; cx.fillStyle = rgba(C.bg, .62); cx.fillRect(px - cw / 2 + .6 * u, y2 - 6 * u, cw - 1.2 * u, 13 * u); txt(both(id), px, y2 - 1 * u, 6, { al: 'center', w: 700, c: fg, fit: cw - 4 * u }); cap(l, px, y2 + 4.3 * u, { al: 'center', size: 1.6, c: fg, fit: cw - 3 * u }); });
}
function banners(list, t) {
  list.slice(0, 3).forEach((x, i) => { const c = x.a.level === 'bad' ? C.bad : C.warn, w = Math.min(VW * .9, 62 * u), h = 6 * u, X = L.cx - w / 2, Y = (tall ? 12 : 11.5) * u + i * 7 * u, a = ease((Date.now() - x.since) / 250), cut = 1.6 * u; cx.save(); cx.globalAlpha = a; cx.fillStyle = c; cx.beginPath(); cx.moveTo(X + cut, Y); cx.lineTo(X + w, Y); cx.lineTo(X + w - cut, Y + h); cx.lineTo(X, Y + h); cx.fill(); txt(x.a.text.toUpperCase(), L.cx, Y + h / 2 + .1 * u, 3, { al: 'center', w: 700, sp: .08, c: C.bg, fit: w - 6 * u, min: .55 }); cx.restore(); });
}

// ---------------------------------------------------------------- which scene

function wanted() {
  if (!frame) return 'standby'; if (opts.scene !== 'auto') return opts.scene;
  const c = F.contextOf(frame); if (c === 'menu') return 'standby'; if (c === 'foot' || c === 'eva') return 'foot'; if (!frame.vehicle) return c === 'turret' ? 'combat' : 'foot';
  if (c === 'quantum') return 'quantum'; const rad = raw(FI + 'radar_altitude'), gear = raw(VS + 'flight.state.gear');
  if (raw(FI + 'altitude') !== undefined && !raw(VS + 'flight.state.is_landed') && rad !== undefined && rad < 300 && (gear === 'DEPLOYED' || gear === 'DEPLOYING')) return 'landing';
  return c === 'combat' || c === 'missile' || c === 'turret' ? 'combat' : 'flight';
}
let scene = 'standby', from = null, mix = 1, want = 'standby', wantAt = 0;
function pick() {
  const w = wanted(), now = Date.now(); if (w !== want) { want = w; wantAt = now; }
  if (want !== scene && (now - wantAt > 700 || want === 'standby' || scene === 'standby' || opts.scene !== 'auto')) { from = scene; scene = want; mix = 0; sceneAt = now; }
  mix = Math.min(1, mix + dt / (calm.matches ? .01 : .6)); if (mix >= 1) from = null;
}

// ---------------------------------------------------------------- the loop. 30 pictures a second is plenty and leaves the PC to the game.

let last = 0;
function loop(t) {
  requestAnimationFrame(loop); if (t - last < 31) return; dt = Math.min(.1, (t - last) / 1000); last = t;
  try { paint(t); } catch (e) { for (let i = 0; i < 12; i++) cx.restore(); if (!loop.bad) { loop.bad = true; console.error(e); trouble(e.message); } }
}
let shown = false; // the full-screen alert
function paint(t) {
  pick(); runAlerts(); cx.globalAlpha = 1; cx.fillStyle = C.bg; cx.fillRect(0, 0, W, cv.height); nebula(t);
  const old = from && mix < .5, now = old ? from : scene, a = from ? Math.abs(mix * 2 - 1) : 1; cx.save(); cx.globalAlpha = ease(a);
  if (from && !calm.matches) { const k = old ? 1 + .05 * mix : .95 + .05 * ease(mix * 2 - 1); cx.translate(W / 2, H / 2); cx.scale(k, k); cx.translate(-W / 2, -H / 2); }
  if (strike > 0 && opts.hit && opts.fx && !calm.matches) cx.translate(Math.sin(t * .09) * strike * .8 * u, Math.cos(t * .11) * strike * .6 * u); // a hit shakes the picture
  intro = old || calm.matches ? 1 : ease((Date.now() - sceneAt - 260) / 850); L.xl = L.hl - (1 - intro) * 9 * u; L.xr = L.hr + (1 - intro) * 9 * u;
  S[now].back(t); drawFx(t, true); S[now].draw(t); cx.restore(); intro = 1; L.xl = L.hl; L.xr = L.hr;
  const st = status.state === 'stale'; chrome(S[now].title()); if (st) { cx.fillStyle = rgba(C.bg, .6); cx.fillRect(0, 0, W, H); cap('No new data', L.cx, H / 2, { al: 'center', size: 4, c: C.warn }); }
  const n = (raw(VS + 'shields.faces') || []).length; for (let i = 0; i < 4; i++) { hits[i] = Math.max(0, hits[i] - dt * 1.8); if (hits[i] > .02) sideGlow(i, hits[i], n); }
  const list = [...active.values()].sort((p, q) => (q.a.level === 'bad') - (p.a.level === 'bad')), full = list.find(x => x.a.full && !x.dismissed), rest = list.filter(x => !x.a.full || x.dismissed); // a dismissed alert stays as a line at the top until it ends
  if (shown !== !!full) { shown = !!full; $('#dismiss').hidden = !shown; document.body.classList.toggle('alerted', shown); }
  if (!full && rest.some(x => x.a.level === 'bad' && !x.dismissed)) edges(C.bad, .3 + (calm.matches ? 0 : .12 * Math.sin(t / 500))); if (!full) drawFx(t, false, rest.length ? 13 + 7 * Math.min(3, rest.length) : news.length ? 27 : 0); if (!full && !rest.length) drawNews();
  if (dead) { cx.fillStyle = rgba(C.bg, .7); cx.fillRect(0, 0, W, H); edges(C.bad, .5); txt(dead.type, L.cx, H * .46, 14, { al: 'center', w: 700, sp: .12, c: C.bad, glow: 3, gc: C.bad, fit: VW * .8, min: .3 }); cap(dead.note, L.cx, H * .58, { al: 'center', size: 2.4, c: C.dim }); if (Date.now() > dead.until) dead = null; }
  strike = Math.max(0, strike - dt / .6); if (strike > 0 && opts.hit && !full) hitBorder(ease(strike) * (calm.matches || opts.flash === 'soft' ? .45 : 1)); // the full alert is red already
  if (full) masterAlert(full, t); else banners(rest, t);
}

// ---------------------------------------------------------------- link to Repeater

// what the cockpit view shares with the scenes: one connection, one picture of the game
export const on = { frame: [], status: [], log: [], look: [] };
const tell = (k, v) => { for (const f of on[k]) f(v); };
export { frame, status, fields, units, opts, C, val, raw, both, show, tone, scene };

const get = async p => { const r = await fetch('/api/' + p); if (!r.ok) throw Object.assign(new Error('Error ' + r.status), { status: r.status }); return r.json(); };
async function loadLook() {
  const { layout: l } = await get('layout'), base = Object.hasOwn(THEMES, l?.theme?.base ?? '') ? l.theme.base : 'holo'; C = { ...THEMES[l && !(l.v >= 2) && base === 'deck' ? 'holo' : base] };
  for (const k in C) if (k !== 'name' && /^#[0-9a-f]{6}$/i.test(l?.theme?.over?.[k])) C[k] = l.theme.over[k]; for (const k in C) if (k !== 'name') document.documentElement.style.setProperty('--' + k, C[k]);
  units = l?.units && typeof l.units === 'object' ? l.units : {}; alerts = Array.isArray(l?.alerts) ? l.alerts.filter(a => a && typeof a.field === 'string' && typeof a.text === 'string') : (await import('./defaults.js')).defaultLayout().alerts;
  for (const a of alerts) if (typeof a.full !== 'boolean') a.full = a.field.endsWith('annunciators.misl');
}
function connect() {
  const es = new EventSource('/api/stream?hz=30');
  es.addEventListener('status', e => { status = JSON.parse(e.data); tell('status'); });
  es.addEventListener('layout', () => loadLook().catch(() => {}));
  es.addEventListener('noframe', () => { frame = null; lastFaces = null; lastShip = undefined; strike = 0; dead = null; forget(); news.length = 0; for (const k in seen) delete seen[k]; trail.length = 0; trip = null; tell('frame'); });
  es.addEventListener('frame', e => {
    frame = JSON.parse(e.data); frameAt = Date.now(); watchHits(); watchFx(); watchNews(); const a = raw(FI + 'altitude');
    if (!trail.length || frameAt - trail[trail.length - 1].t > 250) { trail.push({ t: frameAt, a: a === undefined ? null : a, g: raw(FI + 'g_meter.current') ?? null }); while (trail.length && frameAt - trail[0].t > 60000) trail.shift(); }
    tell('frame');
  });
  es.addEventListener('log', e => { const m = JSON.parse(e.data); tell('log', m); if (m.history) return; for (const x of m.entries) { if (x.type === 'ACTOR_DOWNED') dead = { type: 'INCAPACITATED', note: 'Waiting for rescue', until: Date.now() + 12000 }; if (x.type === 'ACTOR_DEAD') dead = { type: 'KILLED', note: 'Regenerating', until: Date.now() + 45000 }; if (x.type === 'ACTOR_SPAWN' || x.type === 'ACTOR_RESPAWN') { dead = null; forget(); quietUntil = Date.now() + 3000; } } });
  es.onerror = () => { frame = null; status = { state: 'lost', message: 'Start Repeater again to continue.' }; tell('status'); tell('frame'); if (es.readyState === EventSource.CLOSED) { es.close(); setTimeout(start, 3000); } };
}
let running = false;
async function start() {
  const key = new URLSearchParams(location.hash.slice(1)).get('pair'); // from the code on the game computer
  if (key) {
    history.replaceState(null, '', location.pathname);
    try { await fetch('/api/pair', { method: 'POST', headers: { 'X-Repeater': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }); } catch { /* shown below */ }
  }
  try { $('#p-back').hidden = (await get('me')).local; fields = F.buildCatalog(await get('schema')); await loadLook(); tell('look'); connect(); }
  catch (e) {
    if (e.status === 401) { location.replace('/#next=' + (cockpit ? 'cockpit' : 'display')); return; } // the pairing form is there, and it leads back here
    status = { state: 'lost', message: 'Start Repeater again to continue.' }; setTimeout(start, 4000); }
  if (!running) { running = true; $('#note').hidden = true; requestAnimationFrame(loop); }
}

// ---------------------------------------------------------------- the small panel, shown while the mouse moves

const save = () => { try { localStorage.setItem('repeater.display', JSON.stringify(opts)); } catch { /* private mode */ } };
for (const [k, n] of Object.entries(SCENES)) { const o = document.createElement('option'); o.value = k; o.textContent = n; $('#p-scene').append(o); }
if (!Object.hasOwn(SCENES, opts.scene)) opts.scene = 'auto'; for (const k of ['scene', 'flash']) { $('#p-' + k).value = opts[k]; $('#p-' + k).onchange = e => { opts[k] = e.target.value; save(); e.target.blur(); }; }
for (const k of ['sound', 'news', 'hit', 'fx', 'hide']) { $('#p-' + k).checked = opts[k]; $('#p-' + k).onchange = e => { opts[k] = e.target.checked; if (k === 'news') news.length = 0; save(); }; }
$('#dismiss').onclick = () => { testUntil = 0; for (const x of active.values()) if (x.a.full) { if (x.a.id === 'test') active.delete('test'); else x.dismissed = true; } };
$('#p-test').onclick = e => { testUntil = Date.now() + 5000; e.target.blur(); };
const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); if (!document.documentElement.requestFullscreen) $('#p-full').hidden = true; // iPhone
$('#p-full').onclick = e => { full(); e.target.blur(); }; cv.ondblclick = full;
document.addEventListener('fullscreenchange', () => { $('#p-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
let idle = 0; const wakeUi = e => { if (cockpit && e && e.target !== cv && !$('#panel').contains(e.target)) return; // the buttons beside the scenes do not call up the settings
  document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 2600); }; for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, wakeUi); wakeUi();
const stay = async () => { try { if (!document.hidden) await navigator.wakeLock?.request('screen'); } catch { /* not allowed here */ } }; document.addEventListener('visibilitychange', stay); stay();
Promise.allSettled([document.fonts.load('700 20px Oxanium'), document.fonts.load('500 20px Oxanium'), document.fonts.load('700 20px Titillium')]).then(start);
