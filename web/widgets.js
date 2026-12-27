// The instruments. Each type has: what the editor may change (opts), and make(el, w, app),
// which builds the instrument once and returns { update(frame, now), resize(w, h) }.

import * as F from './fields.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function svg(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  parent?.append(n);
  return n;
}
const put = (n, s) => { if (n._t !== s) { n._t = s; n.textContent = s; } };
// fitLabels picks one text size for a whole panel of lamps: the largest at which every label
// fits its cell, on one line or on two.
function fitLabels(box, labels, status, W, H, cols, rows, scale, holo) {
  const em = holo ? 0.76 : 0.6; // average letter width: the hologram style sets labels in capitals
  const w = (W - (cols - 1) * 3) / cols - 8, h = (H - (rows - 1) * 3) / rows - 6;
  const one = Math.max(3, ...labels.map(l => l.length));
  const two = Math.max(3, ...labels.map(l => {
    let best = l.length;
    for (let i = l.indexOf(' '); i > 0; i = l.indexOf(' ', i + 1)) best = Math.min(best, Math.max(i, l.length - i - 1));
    return best;
  }));
  const size = (len, lines) => Math.min(w / (len * em), h / ((lines + (status ? 0.85 : 0)) * 1.17));
  const a = size(one, 1), b = size(two, 2), wrap = b > a;
  css(box, '--fs', (Math.max(8, Math.min(21, wrap ? b : a)) * scale).toFixed(1) + 'px');
  css(box, '--wrap', wrap ? 'normal' : 'nowrap');
}
// filling tells whether a level is on its way up. It keeps saying so for a moment, because
// a refill or a medical bed raises the value in small steps.
function filling(o, v, now = performance.now()) {
  if (v === undefined) { o.lv = undefined; return ''; }
  if (o.lv !== undefined && v > o.lv + .0012) o.up = now + 900; else if (o.lv !== undefined && v < o.lv - .0012) o.up = 0;
  o.lv = v; return o.up > now ? '1' : '';
}
const flag = (n, k, v) => { if (n['_' + k] !== v) { n['_' + k] = v; if (v === '' || v === false || v == null) delete n.dataset[k]; else n.dataset[k] = v; } };
const css = (n, k, v) => { if (n['$' + k] !== v) { n['$' + k] = v; n.style.setProperty(k, v); } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// read gives everything a widget needs to show one field, using the widget's own options.
function read(app, w, id, frame) {
  const fd = app.field(id);
  if (!fd) return { fd: null, raw: undefined, text: F.NONE, unit: '', tone: 'na' };
  const raw = frame ? fd.get(frame) : undefined;
  const own = w?.opts || {};
  const o = { unit: own.unit, dec: own.dec, low: limits(own.lowWarn, own.lowBad), high: limits(own.highWarn, own.highBad), hide: app.device.hide };
  const [text, unit] = F.text(fd, raw, app.units, o);
  return { fd, raw, text, unit, tone: F.tone(fd, raw, app.units, o), value: F.scalar(fd, raw, app.units, own.unit), o };
}
const isN = v => typeof v === 'number' && isFinite(v);
const limits = (a, b) => isN(a) || isN(b) ? [a, b] : undefined;
function range(app, w, fd, raw) {
  const o = w.opts;
  const lo = isN(o.min) ? o.min : F.minOf(fd, app.units, o.unit);
  let hi = isN(o.max) ? o.max : F.maxOf(fd, raw, app.units, o.unit);
  if (!isN(hi) || hi <= lo) hi = lo + 100;
  return [lo, hi];
}
const labelOf = (app, id) => app.field(id)?.label || 'Unknown field';

// pressable wires one deliberate press to one action. Guarded actions need a long press.
function pressable(app, node, getAction, getHold) {
  let timer = 0;
  const begin = e => {
    if (app.editing || timer) return;
    if (e.type === 'pointerdown' && e.button !== 0) return;
    if (e.type === 'keydown' && (e.repeat || e.key !== 'Enter' && e.key !== ' ')) return;
    const a = getAction();
    if (!a) return;
    if (e.type === 'keydown') e.preventDefault();
    if (!F.GUARDED.has(a)) { app.press(a, getHold?.() || 0, node); return; }
    flag(node, 'arming', '1');
    timer = setTimeout(() => { timer = 0; flag(node, 'arming', ''); app.press(a, 0, node); }, 1200);
  };
  const end = () => {
    if (!timer) return;
    clearTimeout(timer); timer = 0; flag(node, 'arming', '');
    app.toast('Keep pressing for a second to confirm');
  };
  node.addEventListener('pointerdown', begin);
  node.addEventListener('keydown', begin);
  for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) node.addEventListener(t, end);
  node.addEventListener('contextmenu', e => e.preventDefault());
}

const LIMITS = [
  { key: 'lowWarn', type: 'number', label: 'Caution at or below' }, { key: 'lowBad', type: 'number', label: 'Warning at or below' },
  { key: 'highWarn', type: 'number', label: 'Caution at or above' }, { key: 'highBad', type: 'number', label: 'Warning at or above' },
];
const FIELD = { key: 'field', type: 'field', label: 'Shows' };
const UNIT = { key: 'unit', type: 'unit', label: 'Unit' };
const DEC = { key: 'dec', type: 'number', label: 'Decimals', min: 0, max: 4, step: 1 };
const RANGE = [{ key: 'min', type: 'number', label: 'Scale starts at' }, { key: 'max', type: 'number', label: 'Scale ends at' }];

export const TYPES = Object.create(null); // no inherited names: a layout file may ask for any type

// ---------------------------------------------------------------- one value

TYPES.readout = {
  name: 'Number or text', opts: [FIELD, UNIT, DEC, ...LIMITS],
  make(root, w, app) {
    const box = el('div', 'readout'), v = el('span', 'readout-v'), u = el('span', 'readout-u');
    box.append(v, u); root.append(box);
    return {
      update(f) {
        const r = read(app, w, w.opts.field, f);
        put(v, r.text); put(u, r.unit); flag(box, 'tone', r.tone);
        const words = r.text.length > 14;
        flag(box, 'long', words ? '1' : '');
        css(box, '--len', String(Math.max(3, r.text.length + (r.unit ? r.unit.length * 0.5 + 0.4 : 0))));
      },
    };
  },
};

TYPES.radial = {
  name: 'Dial', opts: [FIELD, UNIT, DEC, ...RANGE, ...LIMITS],
  make(root, w, app) {
    const s = svg('svg', { viewBox: '0 0 100 92', class: 'dial' });
    const A0 = 215, SPAN = 250;
    const pt = (a, r) => { const t = (a - 90) * Math.PI / 180; return [50 + r * Math.cos(t), 48 + r * Math.sin(t)]; };
    const arc = (r, a, b) => { const p = pt(a, r), q = pt(b, r); return `M${p[0]} ${p[1]}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${q[0]} ${q[1]}`; };
    svg('path', { d: arc(46.5, A0, A0 + SPAN), class: 'dial-rim' }, s);
    svg('path', { d: arc(40, A0, A0 + SPAN), class: 'dial-track' }, s);
    const zones = svg('g', {}, s), ticks = svg('g', {}, s);
    const fill = svg('path', { class: 'dial-fill' }, s);
    let cuts = '';
    for (let i = 1; i < 50; i++) cuts += `M${pt(A0 + SPAN * i / 50, 36).join(' ')}L${pt(A0 + SPAN * i / 50, 44).join(' ')}`;
    svg('path', { d: cuts, class: 'cuts' }, s);
    const peak = svg('path', { class: 'dial-peak' }, s);
    const val = svg('text', { x: 50, y: 54, class: 'dial-v' }, s);
    const unit = svg('text', { x: 50, y: 67, class: 'dial-u' }, s);
    root.append(s);
    let key = '';
    return {
      update(f) {
        const r = read(app, w, w.opts.field, f);
        if (!r.fd) { put(val, F.NONE); return; }
        const [lo, hi] = range(app, w, r.fd, r.raw);
        const k = lo + '|' + hi;
        if (k !== key) {
          key = k; ticks.replaceChildren(); zones.replaceChildren();
          for (let i = 0; i <= 10; i++) {
            const a = A0 + SPAN * i / 10, p = pt(a, 34.5), q = pt(a, i % 5 ? 32.5 : 30.5);
            svg('path', { d: `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`, class: 'dial-tick' }, ticks);
          }
          for (const i of [0, 1]) {
            const p = pt(A0 + SPAN * i, 40);
            put(svg('text', { x: p[0] + (i ? 3 : -3), y: p[1] + 8, class: 'dial-end' }, ticks), F.num(i ? hi : lo, Number.isInteger(i ? hi : lo) ? 0 : 1));
          }
        }
        const has = r.value !== undefined;
        const at = v => A0 + SPAN * clamp((v - lo) / (hi - lo), 0, 1);
        const zero = at(clamp(0, lo, hi)), here = has ? at(r.value) : zero;
        const a = Math.min(zero, here), b = Math.max(zero, here);
        const d = has && b - a > 0.3 ? arc(40, a, b) : '';
        if (fill._d !== d) { fill._d = d; fill.setAttribute('d', d); }
        flag(fill, 'tone', r.tone);
        const pk = r.fd.peak && r.raw?.max > 0 ? r.raw.max : undefined;
        const pd = pk === undefined ? '' : `M${pt(at(pk), 45).join(' ')}L${pt(at(pk), 35).join(' ')}`;
        if (peak._d !== pd) { peak._d = pd; peak.setAttribute('d', pd); }
        put(val, r.text); put(unit, pk === undefined ? r.unit : `${r.unit}, peak ${F.num(pk, 1)}`);
        const fs = String(clamp(110 / Math.max(3.5, r.text.length), 9, 25));
        if (val._fs !== fs) { val._fs = fs; val.setAttribute('font-size', fs); }
      },
    };
  },
};

// ---------------------------------------------------------------- several values

TYPES.bars = {
  name: 'Bars', opts: [{ key: 'fields', type: 'fields', label: 'Bars' }, { key: 'upright', type: 'bool', label: 'Upright bars' }, UNIT, DEC, ...RANGE, ...LIMITS],
  make(root, w, app) {
    const box = el('div', w.opts.upright ? 'bars upright' : 'bars');
    const ids = w.opts.fields || [];
    css(box, '--n', String(Math.max(1, ids.length)));
    const single = ids.length === 1 ? w : { opts: { ...w.opts, unit: undefined, dec: undefined } };
    const rows = ids.map(id => {
      const row = el('div', 'bar'), name = el('span', 'bar-n', labelOf(app, id)), track = el('span', 'bar-t'), fill = el('span', 'bar-f'), v = el('span', 'bar-v');
      track.append(fill); row.append(name, track, v); box.append(row);
      return { id, row, fill, v };
    });
    root.append(box);
    if (!ids.length) box.append(el('p', 'hint', 'Choose what this shows in the editor.'));
    return {
      update(f) {
        for (const b of rows) {
          const r = read(app, single, b.id, f);
          put(b.v, r.unit && r.unit !== '%' ? `${r.text} ${r.unit}` : r.text + (r.unit || ''));
          flag(b.row, 'tone', r.tone);
          if (!r.fd) continue;
          const [lo, hi] = range(app, single, r.fd, r.raw);
          const p = r.value === undefined ? 0 : clamp((r.value - lo) / (hi - lo), 0, 1);
          const z = lo < 0 ? clamp(-lo / (hi - lo), 0, 1) : 0;
          if (r.fd.low && !r.fd.high && (r.fd.kind === 'ratio' || r.fd.kind === 'gauge')) flag(b.row, 'up', filling(b, r.value === undefined ? undefined : p));
          css(b.fill, '--a', (Math.min(z, p) * 100).toFixed(1) + '%');
          css(b.fill, '--b', (Math.abs(p - z) * 100).toFixed(1) + '%');
        }
      },
    };
  },
};

TYPES.list = {
  name: 'List of values', opts: [{ key: 'fields', type: 'fields', label: 'Rows' }],
  make(root, w, app) {
    const box = el('dl', 'list'), ids = w.opts.fields || [];
    css(box, '--n', String(Math.max(1, ids.length)));
    const rows = ids.map(id => {
      const row = el('div', 'row'), k = el('dt', '', labelOf(app, id)), v = el('dd');
      row.append(k, v); box.append(row);
      return { id, row, v };
    });
    root.append(box);
    if (!ids.length) box.append(el('p', 'hint', 'Choose what this shows in the editor.'));
    return {
      update(f) {
        for (const x of rows) {
          const r = read(app, null, x.id, f);
          put(x.v, r.unit ? (r.unit === '%' || r.unit === '°' ? r.text + r.unit : r.text + ' ' + r.unit) : r.text);
          flag(x.row, 'tone', r.tone);
        }
      },
    };
  },
};

// roomy drops the chosen number of columns where the labels would not be readable, as on a phone.
const roomy = (W, cols, labels) => cols > 0 && W / cols < 14 + 8 * Math.max(...labels.map(l => Math.max(...l.split(' ').map(x => x.length)))) ? 0 : cols;
function gridCols(n, w, h, want, ratio) {
  if (want > 0) return Math.min(want, Math.max(1, n));
  let best = 1, score = -1;
  for (let c = 1; c <= n; c++) {
    const cw = w / c, ch = h / Math.ceil(n / c);
    const s = Math.min(cw / ratio, ch) - (n % c ? 0.5 : 0);
    if (s > score) { score = s; best = c; }
  }
  return best;
}

TYPES.lamps = {
  name: 'Lamps and switches',
  opts: [{ key: 'fields', type: 'fields', label: 'Lamps' }, { key: 'press', type: 'bool', label: 'Press a lamp to switch it', def: true }, { key: 'words', type: 'bool', label: 'Show the state in words', def: true }, { key: 'cols', type: 'number', label: 'Columns (empty: automatic)', min: 1, max: 12, step: 1 }],
  make(root, w, app) {
    const ids = w.opts.fields || [], box = el('div', 'lamps');
    const cells = ids.map(id => {
      const fd = app.field(id), can = w.opts.press !== false && fd?.act;
      const c = el(can ? 'button' : 'div', 'lamp'), n = el('span', 'lamp-n', labelOf(app, id)), s = el('span', 'lamp-s');
      if (can) { c.type = 'button'; pressable(app, c, () => app.canPress(fd.act) ? fd.act : (app.explain(fd.act), null)); }
      c.append(n); if (w.opts.words !== false) c.append(s);
      box.append(c);
      return { id, c, s, act: can ? fd.act : null };
    });
    root.append(box);
    if (!ids.length) box.append(el('p', 'hint', 'Choose what this shows in the editor.'));
    return {
      resize(W, H) {
        const c = gridCols(ids.length, W, H, roomy(W, w.opts.cols, ids.map(id => labelOf(app, id))), 2.1);
        css(box, '--cols', String(c)); css(box, '--rows', String(Math.ceil(ids.length / c) || 1));
        fitLabels(box, ids.map(id => labelOf(app, id)), w.opts.words !== false, W, H, c, Math.ceil(ids.length / c) || 1, app.textScale * (w.scale || 1), app.holo);
      },
      update(f) {
        for (const x of cells) {
          const r = read(app, null, x.id, f);
          flag(x.c, 'tone', r.tone || 'off'); flag(x.c, 'flash', F.flashing(r.raw) ? '1' : '');
          put(x.s, r.tone === 'na' && r.fd?.kind === 'avail' ? 'n/a' : r.text);
          if (x.act) {
            flag(x.c, 'dead', app.canPress(x.act) && r.tone !== 'na' ? '' : '1');
            const on = r.fd.kind === 'bool' ? !!r.raw : r.fd.kind === 'avail' ? !!r.raw?.active : null;
            if (on !== null && x.on !== on) { x.on = on; x.c.setAttribute('aria-pressed', on); }
          }
        }
      },
    };
  },
};

TYPES.pad = {
  name: 'Buttons',
  opts: [{ key: 'buttons', type: 'buttons', label: 'Buttons' }, { key: 'cols', type: 'number', label: 'Columns (empty: automatic)', min: 1, max: 12, step: 1 }],
  make(root, w, app) {
    const list = w.opts.buttons || [], box = el('div', 'lamps pad');
    const cells = list.map(b => {
      const c = el('button', 'lamp key'), label = b.label || F.actionLabel(b.action);
      c.type = 'button'; c.append(el('span', 'lamp-n', label));
      if (F.GUARDED.has(b.action)) { flag(c, 'guard', '1'); c.append(el('span', 'lamp-s', 'Hold')); }
      else if (b.hold) c.append(el('span', 'lamp-s', `${b.hold / 1000} s`));
      pressable(app, c, () => app.canPress(b.action) ? b.action : (app.explain(b.action), null), () => b.hold || 0);
      box.append(c);
      return { b, c };
    });
    root.append(box);
    if (!list.length) box.append(el('p', 'hint', 'Add buttons in the editor.'));
    return {
      resize(W, H) {
        const c = gridCols(list.length, W, H, roomy(W, w.opts.cols, list.map(b => b.label || F.actionLabel(b.action))), 2.1);
        css(box, '--cols', String(c)); css(box, '--rows', String(Math.ceil(list.length / c) || 1));
        fitLabels(box, list.map(b => b.label || F.actionLabel(b.action)), list.some(b => b.hold || F.GUARDED.has(b.action)), W, H, c, Math.ceil(list.length / c) || 1, app.textScale * (w.scale || 1), app.holo);
      },
      update(f) {
        for (const x of cells) {
          flag(x.c, 'dead', app.canPress(x.b.action) ? '' : '1');
          let t = '';
          if (x.b.lit) {
            const r = read(app, null, x.b.lit, f);
            t = x.b.is ? (r.raw !== undefined && String(r.raw) === x.b.is ? 'on' : '') : ['on', 'warn', 'bad'].includes(r.tone) ? r.tone : '';
          }
          flag(x.c, 'tone', t);
        }
      },
    };
  },
};

// ---------------------------------------------------------------- strip chart: one lane per value, one time axis

TYPES.strips = {
  name: 'Strip chart',
  opts: [{ key: 'fields', type: 'fields', label: 'Lanes', numeric: true }, { key: 'span', type: 'select', label: 'Time shown', choices: [[30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes']], def: 60 }, { key: 'auto', type: 'bool', label: 'Scale to what happened', def: false }, ...RANGE],
  make(root, w, app) {
    const ids = w.opts.fields || [], cv = el('canvas', 'canvas'), cx = cv.getContext('2d');
    root.append(cv);
    if (!ids.length) root.append(el('p', 'hint', 'Choose what this shows in the editor.'));
    let W = 0, H = 0, dpr = 1, hover = null, last = 0;
    cv.addEventListener('pointermove', e => { if (!app.editing) { hover = e.offsetX; last = 0; } });
    cv.addEventListener('pointerleave', () => { hover = null; last = 0; });
    const one = ids.length === 1 ? w : { opts: { ...w.opts, min: undefined, max: undefined } };
    const conv = (fd, raw) => F.scalar(fd, raw, app.units);
    function draw(now) {
      const c = app.colors, fs = clamp(H / ids.length / 5.2, 10, 15) * app.textScale * (w.scale || 1), pad = 6;
      const right = fs * 5.4, x0 = pad, x1 = W - right, span = (Number(w.opts.span) || 60) * 1000;
      const axis = fs * 1.5, lane = (H - axis) / ids.length;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H);
      cx.font = `${fs}px ${app.font}`; cx.textBaseline = 'middle';
      cx.strokeStyle = c.line; cx.lineWidth = 1; cx.fillStyle = c.dim;
      const X = t => x1 - (now - t) / span * (x1 - x0);
      cx.textAlign = 'center';
      for (let i = 0; i <= 4; i++) {
        const x = Math.round(x0 + (x1 - x0) * i / 4) + .5;
        cx.beginPath(); cx.moveTo(x, 2); cx.lineTo(x, H - axis); cx.stroke();
        const s = span / 1000 * (4 - i) / 4;
        cx.textAlign = i === 0 ? 'left' : 'center';
        if (x1 - x0 > fs * 16 || i % 4 === 0) cx.fillText(s === 0 ? 'now' : '\u2212' + F.duration(s), x, H - axis / 2);
      }
      const ht = hover === null || hover > x1 || hover < x0 ? null : now - (x1 - hover) / (x1 - x0) * span;
      ids.forEach((id, i) => {
        const fd = app.field(id), y0 = i * lane + 2, yb = y0 + lane - 6;
        if (i) { cx.strokeStyle = c.line; cx.beginPath(); cx.moveTo(0, y0 - 2); cx.lineTo(W, y0 - 2); cx.stroke(); }
        if (!fd) return;
        const hist = app.history.get(id) || [], pts = [];
        let lo = Infinity, hi = -Infinity;
        for (let k = firstAfter(hist, now - span); k < hist.length; k++) {
          const v = hist[k].v === null ? null : conv(fd, hist[k].v);
          pts.push([hist[k].t, v]);
          if (v !== null && v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
        }
        const [a, b] = range(app, one, fd, undefined), any = hi >= lo;
        const known = isN(one.opts.min) || isN(one.opts.max) || fd.kind === 'ratio' || fd.hi !== undefined;
        if (!w.opts.auto && known) { lo = any && !isN(one.opts.min) ? Math.min(a, lo) : a; hi = any && !isN(one.opts.max) ? Math.max(b, hi) : b; }
        else if (!any) { lo = 0; hi = 1; }
        else { const m = Math.max((hi - lo) * .1, Math.abs(hi) * .01, 1e-3); const floor = lo >= 0; lo -= m; hi += m; if (floor) lo = Math.max(0, lo); }
        const top = y0 + fs * 1.35, Y = v => yb - (v - lo) / (hi - lo) * (yb - top);
        cx.strokeStyle = c.series[i % c.series.length]; cx.lineWidth = 2; cx.lineJoin = 'round';
        cx.save(); cx.beginPath(); cx.rect(x0, y0, x1 - x0, lane); cx.clip(); cx.beginPath();
        let pen = false, pt = 0;
        for (const [t, v] of pts) {
          if (v === null || v === undefined || t - pt > 3000 && pen) pen = false;
          if (v !== null && v !== undefined) { pen ? cx.lineTo(X(t), Y(v)) : cx.moveTo(X(t), Y(v)); pen = true; }
          pt = t;
        }
        cx.stroke();
        if (app.holo) glowArea(cx, pts, X, Y, yb, top, cx.strokeStyle);
        cx.restore();
        let show = hist.length ? hist[hist.length - 1] : null;
        if (ht !== null) {
          const k = clamp(firstAfter(hist, ht), 0, Math.max(0, hist.length - 1)); show = hist[k] || null;
          const v = show && show.v !== null ? conv(fd, show.v) : undefined;
          if (v !== undefined) { cx.fillStyle = c.series[i % c.series.length]; cx.beginPath(); cx.arc(X(show.t), Y(v), 4, 0, 7); cx.fill(); }
        }
        const [tx, un] = F.text(fd, show ? show.v ?? undefined : undefined, app.units);
        cx.textAlign = 'left'; cx.fillStyle = c.dim; if (ids.length > 1 || !w.title) cx.fillText(fd.label, x0 + 6, y0 + fs * .8);
        cx.fillStyle = c.text; cx.font = `bold ${fs * 1.25}px ${app.font}`; cx.fillText(tx, x1 + 8, y0 + lane * .5 - fs * .5, right - 10);
        cx.font = `${fs}px ${app.font}`; cx.fillStyle = c.dim; cx.fillText(un, x1 + 8, y0 + lane * .5 + fs * .8, right - 10);
        if (lane > fs * 5) {
          cx.textAlign = 'right'; cx.font = `${fs * .85}px ${app.font}`;
          const tick = v => Math.abs(v) >= 1e6 ? F.big(v) : F.num(v, hi - lo < 5 ? 1 : 0);
          cx.fillText(tick(hi), x1 - 4, top); cx.fillText(tick(lo), x1 - 4, yb - fs * .3);
          cx.font = `${fs}px ${app.font}`;
        }
      });
      if (ht !== null) { cx.strokeStyle = c.dim; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(hover + .5, 0); cx.lineTo(hover + .5, H - axis); cx.stroke(); }
    }
    return {
      resize(a, b) { W = a; H = b; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; last = 0; },
      update(f, now) { if (W > 40 && H > 24 && ids.length && now - last >= 100) { last = now; draw(app.clock()); } },
      tick: true,
    };
  },
};
// glowArea shades the space under a line and marks its newest point.
function glowArea(cx, pts, X, Y, yb, top, color) {
  const g = cx.createLinearGradient(0, top, 0, yb); g.addColorStop(0, color + '55'); g.addColorStop(1, color + '00'); cx.fillStyle = g;
  let run = [];
  const flush = () => {
    if (run.length > 1) { cx.beginPath(); cx.moveTo(X(run[0][0]), yb); for (const [t, v] of run) cx.lineTo(X(t), Y(v)); cx.lineTo(X(run[run.length - 1][0]), yb); cx.fill(); }
    run = [];
  };
  let pt = 0;
  for (const p of pts) { if (p[1] === null || p[1] === undefined || p[0] - pt > 3000) flush(); if (p[1] !== null && p[1] !== undefined) run.push(p); pt = p[0]; }
  const end = run[run.length - 1]; flush();
  if (end) { cx.save(); cx.shadowColor = color; cx.shadowBlur = 10; cx.fillStyle = color; cx.beginPath(); cx.arc(X(end[0]) - 2, Y(end[1]), 3, 0, 7); cx.fill(); cx.restore(); }
}
function firstAfter(h, t) {
  let a = 0, b = h.length;
  while (a < b) { const m = (a + b) >> 1; if (h[m].t < t) a = m + 1; else b = m; }
  return a;
}

// ---------------------------------------------------------------- flight display

TYPES.flight = {
  name: 'Flight display',
  opts: [{ key: 'alt', type: 'select', label: 'Right tape', choices: [['auto', 'Ground when low, sea level when high'], ['radar', 'Above ground'], ['sea', 'Above sea level']], def: 'auto' }, { key: 'heading', type: 'bool', label: 'Heading ribbon', def: true }],
  make(root, w, app) {
    const cv = el('canvas', 'canvas'), cx = cv.getContext('2d'); root.append(cv);
    let W = 0, H = 0, dpr = 1;
    const spd = () => app.field('vehicle.state.flight.instruments.speed'), P = 'vehicle.state.flight.instruments.';
    function tape(x, y, wd, ht, v, step, side, label, txt, fs, c) {
      cx.save(); cx.beginPath(); cx.rect(x, y, wd, ht); cx.clip();
      cx.fillStyle = c.raised; cx.fillRect(x, y, wd, ht);
      cx.strokeStyle = c.dim; cx.fillStyle = c.dim; cx.lineWidth = 1.5; cx.font = `${fs}px ${app.font}`; cx.textBaseline = 'middle';
      cx.textAlign = side > 0 ? 'left' : 'right';
      if (v !== undefined) {
        const per = fs * 2.6, mid = y + ht / 2, edge = side > 0 ? x : x + wd;
        const from = Math.floor(v / step - ht / 2 / per) - 1, to = Math.ceil(v / step + ht / 2 / per) + 1;
        for (let k = from; k <= to; k++) {
          for (const half of [0, .5]) {
            if (side < 0 && k + half < 0) continue; // no negative speeds
            const yy = mid - ((k + half) - v / step) * per;
            cx.beginPath(); cx.moveTo(edge, yy); cx.lineTo(edge + side * (half ? 5 : 9), yy); cx.stroke();
            if (!half) cx.fillText(short(k * step), edge + side * 13, yy, wd - 16);
          }
        }
      }
      cx.restore();
      const bh = fs * 2.2, by = y + ht / 2 - bh / 2;
      cx.fillStyle = c.bg; cx.fillRect(x, by, wd, bh); cx.strokeStyle = c.text; cx.lineWidth = 1.5; cx.strokeRect(x + .75, by, wd - 1.5, bh);
      cx.fillStyle = c.text; cx.textAlign = 'center'; cx.font = `bold ${fs * 1.35}px ${app.font}`; cx.fillText(txt, x + wd / 2, by + bh / 2 + 1, wd - 8);
      cx.font = `${fs * .9}px ${app.font}`; cx.fillStyle = c.dim; cx.fillText(label, x + wd / 2, y - fs * .8, wd + 10);
    }
    const short = v => Math.abs(v) >= 1e6 ? F.big(v) : Math.abs(v) >= 1e5 ? F.num(v / 1000, 0) + 'k' : F.num(v, 0);
    const nice = (v, fast) => { const a = Math.abs(v); return a > 1e6 ? 10 ** Math.floor(Math.log10(a) - .5) : a > 2e4 ? 5000 : a > 4000 ? 1000 : a > 1200 ? 200 : a > 400 ? 100 : fast ? 50 : a > 80 ? 50 : 10; };
    return {
      resize(a, b) { W = a; H = b; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; },
      update(f) {
        if (W < 60 || H < 50) return;
        const c = app.colors, get = k => f ? F.at(f, P + k) : undefined;
        const fs = clamp(Math.min(W / 32, H / 17), 9, 24) * app.textScale * (w.scale || 1);
        cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H); cx.textBaseline = 'middle';
        if (app.holo) { drawHud(cx, W, H, fs, f, w, app, { nice, short }); return; }
        const top = w.opts.heading !== false ? fs * 4.3 : fs * 1.8, tw = clamp(W * .19, fs * 5, fs * 8), ht = H - top - fs * .6;
        const raw = get('speed'), sp = F.scalar(spd(), raw, app.units), su = F.unitOf(spd(), app.units);
        tape(2, top, tw, ht, sp, sp === undefined ? 50 : nice(sp, true), -1, 'Speed, ' + su, sp === undefined ? F.NONE : short(sp), fs, c);
        const lf = app.field(P + 'altitude'), sea = get('altitude'), rad = get('radar_altitude');
        const nearSpace = sea === undefined && rad !== undefined && rad <= 0; // unset optional + default 0: no reading
        const useRadar = w.opts.alt === 'radar' || w.opts.alt !== 'sea' && rad !== undefined && !nearSpace && rad < 2000;
        const av = F.scalar(lf, useRadar ? (nearSpace ? undefined : rad) : sea, app.units), au = F.unitOf(lf, app.units);
        tape(W - tw - 2, top, tw, ht, av, av === undefined ? 50 : nice(av), 1, useRadar ? 'Ground, ' + au : 'Sea level, ' + au, av === undefined ? F.NONE : short(av), fs, c);
        // centre: climb angle, only where the game gives a horizon to measure against
        const x0 = tw + fs * 1.4, x1 = W - tw - fs * 1.4, mx = (x0 + x1) / 2, my = top + ht / 2, ang = f ? F.climbAngle(f) : undefined;
        if (x1 - x0 > fs * 7) {
          cx.save(); cx.beginPath(); cx.rect(x0, top, x1 - x0, ht); cx.clip();
          const deg = ht / 60;
          if (ang !== undefined) {
            for (let k = -90; k <= 90; k += 10) {
              const y = my + (ang - k) * deg, half = (k === 0 ? .46 : k % 30 ? .16 : .24) * (x1 - x0);
              if (y < top || y > top + ht) continue;
              cx.strokeStyle = k === 0 ? c.accent : c.line; cx.lineWidth = k === 0 ? 2.5 : 1.5;
              cx.beginPath(); cx.moveTo(mx - half, y); cx.lineTo(mx + half, y); cx.stroke();
              if (k && Math.abs(y - my) > fs * 1.6 && y < top + ht - fs * 5) { cx.fillStyle = c.dim; cx.font = `${fs * .85}px ${app.font}`; cx.textAlign = 'left'; cx.fillText(F.num(k, 0), mx + half + 5, y); }
            }
          }
          cx.strokeStyle = ang === undefined ? c.line : c.warn; cx.lineWidth = 3;
          const s = Math.min(fs * 2.4, (x1 - x0) / 5);
          cx.beginPath(); cx.moveTo(mx - s * 1.6, my); cx.lineTo(mx - s * .6, my); cx.lineTo(mx - s * .6, my + s * .3); cx.moveTo(mx + s * 1.6, my); cx.lineTo(mx + s * .6, my); cx.lineTo(mx + s * .6, my + s * .3); cx.stroke();
          cx.beginPath(); cx.arc(mx, my, 2.5, 0, 7); cx.fillStyle = cx.strokeStyle; cx.fill();
          cx.restore();
          const vf = app.field(P + 'vertical_speed_indicator'), vs = F.text(vf, get('vertical_speed_indicator'), app.units), by = top + ht - fs * 1;
          cx.textAlign = 'center'; cx.font = `${fs}px ${app.font}`;
          const line = ang === undefined ? (raw === undefined ? 'No flight data' : F.at(f, 'vehicle.state.flight.state.is_landed') ? 'On the ground' : sea === undefined ? 'In space' : 'Holding still') : `Climb ${vs[0]} ${vs[1]}, ${F.num(ang, 0)}°`;
          cx.fillStyle = c.panel; const lw = cx.measureText(line).width; cx.fillRect(mx - lw / 2 - 6, by - fs * .9, lw + 12, fs * 1.8);
          cx.fillStyle = c.text; cx.fillText(line, mx, by, x1 - x0);
        }
        if (w.opts.heading !== false) {
          const hd = get('heading'), y = fs * .3, hh = fs * 2.5, per = (x1 - x0) / 80;
          cx.fillStyle = c.raised; cx.fillRect(x0, y, x1 - x0, hh);
          if (hd !== undefined) {
            cx.save(); cx.beginPath(); cx.rect(x0, y, x1 - x0, hh); cx.clip(); cx.textAlign = 'center'; cx.font = `${fs}px ${app.font}`; cx.lineWidth = 1.5;
            for (let k = Math.floor((hd - 45) / 5) * 5; k <= hd + 45; k += 5) {
              const x = mx + (k - hd) * per, d = ((k % 360) + 360) % 360;
              cx.strokeStyle = c.dim; cx.beginPath(); cx.moveTo(x, y + hh); cx.lineTo(x, y + hh - (k % 10 ? 5 : 9)); cx.stroke();
              if (k % 30 === 0) { cx.fillStyle = c.dim; cx.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] || String(d).padStart(3, '0'), x, y + hh * .4); }
            }
            cx.restore();
          }
          const bw = fs * 3.4;
          cx.fillStyle = c.bg; cx.fillRect(mx - bw / 2, y, bw, hh - 6); cx.strokeStyle = c.text; cx.strokeRect(mx - bw / 2, y, bw, hh - 6);
          cx.fillStyle = c.text; cx.textAlign = 'center'; cx.font = `bold ${fs * 1.25}px ${app.font}`;
          cx.fillText(hd === undefined ? F.NONE : String(Math.round(hd) % 360).padStart(3, '0'), mx, y + (hh - 6) / 2 + 1);
        }
      },
    };
  },
};

// drawHud is the hologram version: open scales that fade out, a climb ladder and a flight path mark.
function drawHud(cx, W, H, fs, f, w, app, { nice, short }) {
  const c = app.colors, P = 'vehicle.state.flight.instruments.', get = k => f ? F.at(f, P + k) : undefined;
  const ribbon = w.opts.heading !== false, top = ribbon ? fs * 4.6 : fs * 2.2, bot = H - fs * .8, ht = bot - top, my = top + ht / 2, mx = W / 2;
  const tw = clamp(W * .17, fs * 5, fs * 8), xl = tw + 4, xr = W - tw - 4;
  const font = (k, b) => { cx.font = `${b ? 700 : 500} ${fs * k}px ${app.font}`; };
  const line = (...p) => { cx.beginPath(); for (let i = 0; i < p.length; i += 2) i ? cx.lineTo(p[i], p[i + 1]) : cx.moveTo(p[i], p[i + 1]); cx.stroke(); };
  const glow = (on, color = c.accent) => { cx.shadowColor = color; cx.shadowBlur = on ? 9 : 0; };
  const fade = d => Math.max(0, 1 - d * d * 1.05);

  // scale: dir -1 for the left one (its ticks point away from the middle), 1 for the right one
  const scale = (x, dir, v, step, name, unit, txt, floor) => {
    const per = fs * 2.7;
    cx.lineWidth = 1.5; cx.textAlign = dir < 0 ? 'right' : 'left'; font(1);
    const g = cx.createLinearGradient(0, top, 0, bot); g.addColorStop(0, c.accent + '00'); g.addColorStop(.5, c.accent); g.addColorStop(1, c.accent + '00');
    cx.strokeStyle = g; line(x, top, x, bot);
    if (v !== undefined) {
      for (let k = Math.floor((v / step - ht / 2 / per) * 5); k <= (v / step + ht / 2 / per) * 5; k++) {
        const y = my - (k / 5 - v / step) * per, a = fade(Math.abs(y - my) / (ht / 2)), major = k % 5 === 0;
        if (a <= 0 || floor && k < 0) continue;
        cx.globalAlpha = a; cx.strokeStyle = major ? c.accent : c.line; line(x, y, x + dir * (major ? fs * .75 : fs * .38), y);
        if (major && Math.abs(y - my) > fs * 1.5) { cx.fillStyle = c.dim; cx.fillText(short(k / 5 * step), x + dir * fs * 1.05, y, tw - fs * 1.2); }
      }
      cx.globalAlpha = 1;
    }
    const bh = fs * 1.15, tip = x + dir * fs * .35, a = x + dir * fs * .95, z = x + dir * (tw - 1), cut = fs * .4;
    cx.beginPath(); cx.moveTo(tip, my); cx.lineTo(a, my - bh); cx.lineTo(z - dir * cut, my - bh); cx.lineTo(z, my - bh + cut); cx.lineTo(z, my + bh); cx.lineTo(a, my + bh); cx.closePath();
    cx.fillStyle = c.bg; cx.fill(); cx.fillStyle = c.accent + '26'; cx.fill(); cx.strokeStyle = c.accent; glow(true); cx.stroke(); glow(false);
    cx.textAlign = 'center'; cx.fillStyle = c.text; font(1.45, true); cx.fillText(txt, (a + z) / 2, my + 1, Math.abs(z - a) - fs * .7);
    cx.textAlign = dir < 0 ? 'left' : 'right'; const ex = dir < 0 ? 2 : W - 2; font(.95, true); cx.fillStyle = c.accent; cx.fillText(name, ex, top - fs * 2);
    font(.8); cx.fillStyle = c.dim; cx.fillText(unit, ex, top - fs * .85);
  };
  const sf = app.field(P + 'speed'), raw = get('speed'), sp = F.scalar(sf, raw, app.units);
  scale(xl, -1, sp, sp === undefined ? 50 : nice(sp, true), 'SPEED', F.unitOf(sf, app.units), sp === undefined ? F.NONE : short(sp), true);
  const lf = app.field(P + 'altitude'), sea = get('altitude'), rad = get('radar_altitude'), none = sea === undefined && rad !== undefined && rad <= 0;
  const radar = w.opts.alt === 'radar' || w.opts.alt !== 'sea' && rad !== undefined && !none && rad < 2000;
  const av = F.scalar(lf, radar ? (none ? undefined : rad) : sea, app.units);
  scale(xr, 1, av, av === undefined ? 50 : nice(av), radar ? 'GROUND' : 'SEA LEVEL', F.unitOf(lf, app.units), av === undefined ? F.NONE : short(av));

  // the middle: climb ladder and flight path mark
  const x0 = xl + fs * 1.6, x1 = xr - fs * 1.6, half = (x1 - x0) / 2, ang = f ? F.climbAngle(f) : undefined;
  if (half > fs * 4) {
    const deg = ht / 56, gap = fs * 2.2;
    if (ang !== undefined) {
      for (let k = -90; k <= 90; k += 10) {
        const y = my + (ang - k) * deg, a = fade(Math.abs(y - my) / (ht / 2)), len = k === 0 ? half * .92 : Math.min(half * .5, fs * 7);
        if (a <= 0 || y > bot - fs * 2.2) continue;
        cx.globalAlpha = a; cx.strokeStyle = k === 0 ? c.text : c.accent; cx.lineWidth = k === 0 ? 2 : 1.4; cx.setLineDash(k < 0 ? [fs * .7, fs * .4] : []);
        const e = k === 0 ? 0 : Math.sign(k) * fs * .5;
        line(mx - gap, y, mx - len, y, mx - len, y + e); line(mx + gap, y, mx + len, y, mx + len, y + e); cx.setLineDash([]);
        if (k) { font(.85); cx.fillStyle = c.dim; cx.textAlign = 'left'; cx.fillText(F.num(k, 0), mx + len + fs * .4, y); }
      }
      cx.globalAlpha = 1;
    }
    const live = raw !== undefined, col = live ? c.good : c.line, q = fs * .75;
    cx.strokeStyle = col; cx.lineWidth = 2; glow(live, col);
    cx.beginPath(); cx.arc(mx, my, q, 0, 7); cx.stroke(); line(mx - q, my, mx - q * 2.5, my); line(mx + q, my, mx + q * 2.5, my); line(mx, my - q, mx, my - q * 1.9); glow(false);
    cx.strokeStyle = c.line; cx.lineWidth = 1.5; const b = fs * 1.2;
    for (const [x, y, dx, dy] of [[x0, top, 1, 1], [x1, top, -1, 1], [x0, bot, 1, -1], [x1, bot, -1, -1]]) line(x + dx * b, y, x, y, x, y + dy * b);
    const vs = F.text(app.field(P + 'vertical_speed_indicator'), get('vertical_speed_indicator'), app.units);
    const msg = !live ? 'NO FLIGHT DATA' : ang !== undefined ? `CLIMB ${vs[0]} ${vs[1]}   ${F.num(ang, 0)}°` : F.at(f, 'vehicle.state.flight.state.is_landed') ? 'ON THE GROUND' : sea === undefined ? 'IN SPACE' : 'HOLDING STILL';
    cx.textAlign = 'center'; font(1); cx.fillStyle = c.text; cx.fillText(msg, mx, bot - fs * .9, half * 2 - b * 2);
  }
  if (ribbon) {
    const hd = get('heading'), y = fs * 2.9, per = half * 2 / 70; cx.lineWidth = 1.5;
    const g = cx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, c.accent + '00'); g.addColorStop(.5, c.accent); g.addColorStop(1, c.accent + '00'); cx.strokeStyle = g; line(x0, y, x1, y);
    if (hd !== undefined) {
      cx.textAlign = 'center';
      for (let k = Math.ceil((hd - 35) / 5) * 5; k <= hd + 35; k += 5) {
        const x = mx + (k - hd) * per, a = fade(Math.abs(x - mx) / half), d = ((k % 360) + 360) % 360; if (a <= 0) continue;
        cx.globalAlpha = a; cx.strokeStyle = k % 10 ? c.line : c.accent; line(x, y, x, y - fs * (k % 10 ? .4 : .7));
        if (k % 30 === 0 && Math.abs(x - mx) > fs * 2.6) { font(d % 90 ? .95 : 1.1, !(d % 90)); cx.fillStyle = d % 90 ? c.dim : c.text; cx.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] || String(d).padStart(3, '0'), x, y - fs * 1.5); }
      }
      cx.globalAlpha = 1;
    }
    const bw = fs * 1.9, t = fs * .25, u = y - fs * .75, cut = fs * .4;
    cx.beginPath(); cx.moveTo(mx - bw + cut, t); cx.lineTo(mx + bw, t); cx.lineTo(mx + bw, u - cut); cx.lineTo(mx + bw - cut, u); cx.lineTo(mx + fs * .4, u); cx.lineTo(mx, y - 1); cx.lineTo(mx - fs * .4, u); cx.lineTo(mx - bw, u); cx.lineTo(mx - bw, t + cut); cx.closePath();
    cx.fillStyle = c.bg; cx.fill(); cx.fillStyle = c.accent + '26'; cx.fill(); cx.strokeStyle = c.accent; glow(true); cx.stroke(); glow(false);
    cx.textAlign = 'center'; font(1.35, true); cx.fillStyle = c.text; cx.fillText(hd === undefined ? F.NONE : String(Math.round(hd) % 360).padStart(3, '0'), mx, (t + u) / 2 + 1);
  }
}

// ---------------------------------------------------------------- shields around the hull

TYPES.shields = {
  name: 'Shields and hull', opts: [],
  make(root, w, app) {
    const s = svg('svg', { viewBox: '0 0 120 100', class: 'shields' });
    const pt = (a, r) => { const t = (a - 90) * Math.PI / 180; return [60 + r * Math.cos(t), 50 + r * Math.sin(t)]; };
    const arc = (r, a, b) => { const p = pt(a, r), q = pt(b, r); return `M${p.map(v => v.toFixed(2)).join(' ')}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${q.map(v => v.toFixed(2)).join(' ')}`; };
    svg('circle', { cx: 60, cy: 50, r: 34.5, class: 'sh-inner' }, s);
    const rings = svg('g', {}, s);
    let cuts = '';
    for (let a = 2; a < 360; a += 4) cuts += `M${pt(a, 41).map(v => v.toFixed(2)).join(' ')}L${pt(a, 49).map(v => v.toFixed(2)).join(' ')}`;
    svg('path', { d: cuts, class: 'cuts' }, s);
    svg('path', { d: 'M60 25L66 42L78 54L78 60L67 58L65 68L55 68L53 58L42 60L42 54L54 42Z', class: 'hull' }, s);
    svg('path', { d: 'M60 25L60 40M54 42L60 46L66 42M53 58L56 50M67 58L64 50M55 68L57 60L63 60L65 68', class: 'hull-in' }, s);
    const hull = svg('text', { x: 60, y: 53, class: 'hull-v' }, s);
    const foot = svg('text', { x: 60, y: 75, class: 'hull-n' }, s);
    put(foot, 'Hull');
    root.append(s);
    let shape = -1, parts = [];
    const layout = { 1: [[180, 359]], 2: [[0, 82], [180, 82]], 4: [[0, 40], [180, 40], [270, 40], [90, 40]] };
    return {
      update(f) {
        const faces = f ? F.at(f, 'vehicle.state.shields.faces') || [] : [], n = layout[faces.length] ? faces.length : 0;
        if (n !== shape) {
          shape = n; rings.replaceChildren(); parts = [];
          for (const [mid, half] of layout[n] || layout[4]) {
            const a = n === 1 ? .5 : mid - half, b = n === 1 ? 359.5 : mid + half;
            svg('path', { d: arc(45, a, b), class: 'sh-track' }, rings);
            const fill = svg('path', { class: 'sh-fill' }, rings);
            const label = svg('text', { x: mid === 90 ? 98 : mid === 270 ? 22 : 60, y: mid === 0 || n === 1 ? 18.5 : mid === 180 ? 87.5 : 40, class: 'sh-v', 'text-anchor': mid === 90 ? 'end' : mid === 270 ? 'start' : 'middle' }, rings);
            parts.push({ mid, half, fill, label });
          }
        }
        parts.forEach((p, i) => {
          const v = n ? faces[i] ?? 0 : 0, h = p.half * (n === 1 ? .999 : 1) * v / (n === 1 ? 2 : 1);
          const d = v > .01 ? arc(45, p.mid - h, p.mid + h) : '';
          if (p.fill._d !== d) { p.fill._d = d; p.fill.setAttribute('d', d); }
          flag(p.fill, 'up', filling(p, n ? v : undefined)); flag(p.fill, 'tone', v <= .25 ? 'bad' : v <= .5 ? 'warn' : 'on');
          put(p.label, n ? Math.round(v * 100) + '%' : F.NONE);
        });
        const h = read(app, null, 'vehicle.state.health', f);
        put(hull, h.text === F.NONE ? h.text : h.text + '%'); flag(s, 'tone', h.tone);
      },
    };
  },
};

// ---------------------------------------------------------------- modes, quantum, weapons, place, contract

TYPES.mode = {
  name: 'Master mode', opts: [],
  make(root, w, app) {
    const box = el('div', 'mode');
    const keys = [['SCM', 'SCM', 'v_master_mode_set_scm'], ['NAVIGATION', 'NAV', 'v_master_mode_set_nav'], ['STEALTH', 'Stealth', 'v_master_mode_set_stealth']].map(([v, t, a]) => {
      const b = el('button', 'mode-k'); b.type = 'button'; const n = el('b', '', t), s = el('span'); b.append(n, s);
      pressable(app, b, () => app.canPress(a) ? a : (app.explain(a), null)); box.append(b);
      return { v, a, b, s };
    });
    root.append(box);
    return {
      update(f) {
        const m = f ? F.at(f, 'vehicle.state.master_mode') : undefined;
        for (const k of keys) {
          const on = m?.mode === k.v;
          if (k.v === 'STEALTH') k.b.hidden = !on && !app.canPress(k.a);
          flag(k.b, 'tone', on ? (m.spooled ? 'on' : 'warn') : ''); flag(k.b, 'dead', app.canPress(k.a) ? '' : '1');
          put(k.s, on ? (m.spooled ? 'Ready' : 'Spooling') : '');
        }
      },
    };
  },
};

TYPES.quantum = {
  name: 'Quantum travel', opts: [],
  make(root, w, app) {
    const Q = 'vehicle.state.quantum_travel.';
    const box = el('div', 'quantum'), head = el('div', 'q-head'), st = el('span', 'q-state'), dest = el('strong', 'q-dest');
    head.append(dest, st);
    const nums = el('div', 'q-nums'), eta = el('span', 'q-eta'), dist = el('span', 'q-dist'); nums.append(eta, dist);
    const bar = n => { const r = el('div', 'bar'), t = el('span', 'bar-t'), fl = el('span', 'bar-f'), v = el('span', 'bar-v'); t.append(fl); r.append(el('span', 'bar-n', n), t, v); return { r, fl, v }; };
    const a = bar('Spool'), b = bar('Calibration'), c = bar('Fuel');
    const bars = el('div', 'bars'); css(bars, '--n', '3'); bars.append(a.r, b.r, c.r);
    box.append(head, nums, bars); root.append(box);
    return {
      update(f) {
        const g = k => read(app, null, Q + k, f), s = g('state'), d = g('destination.display_name'), e = g('eta_seconds'), r = g('remaining_distance_m');
        put(st, s.text); flag(st, 'tone', s.tone); put(dest, d.text === F.NONE ? 'No destination' : d.text); flag(dest, 'tone', d.raw ? 'target' : 'na');
        const idle = !d.raw && e.text === F.NONE; flag(eta, 'idle', idle ? '1' : ''); put(eta, e.text !== F.NONE ? e.text : idle ? (s.raw === undefined ? 'Take the pilot seat to see the drive.' : 'Set a route in the star map.') : 'Aligning'); put(dist, r.text === F.NONE ? '' : `${r.text} ${r.unit}`);
        for (const [x, id] of [[a, Q + 'spool_ratio'], [b, Q + 'calibration_ratio'], [c, 'vehicle.state.flight.instruments.quantum_fuel']]) {
          const y = read(app, null, id, f); css(x.fl, '--a', '0%'); css(x.fl, '--b', (y.value || 0).toFixed(1) + '%');
          put(x.v, y.text + (y.unit || '')); flag(x.r, 'tone', y.tone);
        }
      },
    };
  },
};

TYPES.weapons = {
  name: 'Weapons', opts: [{ key: 'all', type: 'bool', label: 'Show weapons outside the active preset', def: true }],
  make(root, w, app) {
    const box = el('div', 'weapons'), head = el('div', 'w-head'), name = el('strong'), cm = el('span'); head.append(name, cm);
    const list = el('div', 'w-list'); box.append(head, list); root.append(box);
    let rows = [];
    return {
      update(f) {
        const x = f ? f.weapons : undefined;
        put(name, x ? x.preset_name || 'No preset' : 'No weapon controls');
        const d = read(app, null, 'x.decoys', f), n = read(app, null, 'x.noise', f);
        put(cm, x ? `Decoys ${d.text}   Noise ${n.text}` : '');
        const ws = (x?.weapons || []).filter(g => w.opts.all !== false || g.contained_in_preset);
        if (rows.length !== ws.length) {
          list.replaceChildren(); css(list, '--n', String(Math.max(4, ws.length)));
          rows = ws.map(() => { const r = el('div', 'w-row'), a = el('span', 'w-n'), s = el('span', 'w-s'); r.append(a, s); list.append(r); return { r, a, s }; });
        }
        ws.forEach((g, i) => {
          put(rows[i].a, g.name); put(rows[i].s, !g.is_powered ? 'No power' : g.ready_to_fire ? 'Ready' : 'Not ready');
          flag(rows[i].r, 'tone', !g.is_powered ? 'off' : g.ready_to_fire ? 'on' : 'warn'); flag(rows[i].r, 'out', g.contained_in_preset ? '' : '1');
        });
      },
    };
  },
};

TYPES.place = {
  name: 'Location and law', opts: [],
  make(root, w, app) {
    const box = el('div', 'place'), here = el('strong', 'pl-here'), path = el('span', 'pl-path'), law = el('span', 'pl-law'), arm = el('span', 'pl-arm');
    const foot = el('div', 'pl-foot'); foot.append(law, arm); box.append(here, path, foot); root.append(box);
    return {
      update(f) {
        const l = f ? F.at(f, 'actor.state.location') : undefined, h = (l?.hierarchy || []).map(x => x.display_name || x.id);
        put(here, h.length ? h[h.length - 1] : 'Unknown location'); css(box, '--len', String(Math.max(8, here.textContent.length)));
        put(path, h.slice(0, -1).reverse().join(', ')); put(law, l?.jurisdiction ? 'Law: ' + (l.jurisdiction.display_name || l.jurisdiction.id) : l ? 'No jurisdiction' : '');
        put(arm, l?.armistice_zone ? 'Armistice zone' : ''); flag(arm, 'tone', l?.armistice_zone ? 'on' : '');
      },
    };
  },
};

TYPES.contract = {
  name: 'Tracked contract', opts: [],
  make(root, w, app) {
    const box = el('div', 'contract'), t = el('strong', 'c-title'), by = el('span', 'c-by'), o = el('p', 'c-obj'), foot = el('div', 'c-foot'), pips = el('span', 'c-pips'), left = el('span', 'c-left');
    foot.append(pips, left); box.append(t, by, o, foot); root.append(box);
    return {
      update(f) {
        const c = f ? F.at(f, 'actor.state.tracked_contract') : undefined, d = c?.details;
        put(t, d ? d.title || 'Untitled contract' : c ? 'Loading contract' : 'No tracked contract'); put(by, d?.giver_name ? 'From ' + d.giver_name : '');
        put(o, d ? d.current_objective?.text || (d.objectives_total && d.objectives_completed >= d.objectives_total ? 'All objectives done' : 'No active objective') : c ? '' : 'Track one in mobiGlas and it shows here.');
        const all = d?.objectives_total || 0, done = d?.objectives_completed || 0, k = done + '/' + all;
        if (pips._k !== k) {
          pips._k = k; pips.replaceChildren();
          if (all && all <= 12) for (let i = 0; i < all; i++) { const p = el('i'); if (i < done) p.dataset.done = '1'; pips.append(p); }
          if (all) pips.append(el('span', '', `${done} of ${all}`));
        }
        const r = read(app, null, 'x.contractleft', f); put(left, r.text === F.NONE ? '' : r.text + ' left'); flag(left, 'tone', r.tone);
      },
    };
  },
};

const EVENTS = { ACTOR_SPAWN: 'Spawned', ACTOR_DEAD: 'Died', ACTOR_ENTER_SEAT: 'Took a seat', ACTOR_LEAVE_SEAT: 'Left the seat', ACTOR_RESPAWN: 'Respawned', ACTOR_DOWNED: 'Downed' };
TYPES.log = {
  name: 'Event log', opts: [],
  make(root, w, app) {
    const box = el('ol', 'log'); root.append(box); let last = -1;
    return {
      update() {
        const g = app.log; if (last === (g.length ? g[g.length - 1].id : 0)) return;
        last = g.length ? g[g.length - 1].id : 0; box.replaceChildren();
        if (!g.length) box.append(el('li', 'hint', 'Seat changes, deaths and spawns appear here.'));
        for (const e of g.slice(-60).reverse()) {
          const li = el('li'); li.append(el('time', '', new Date(e.time).toLocaleTimeString('de-CH')), el('span', '', EVENTS[e.type] || F.humanize(e.type.replace('ACTOR_', ''))));
          if (e.type === 'ACTOR_DEAD' || e.type === 'ACTOR_DOWNED') li.dataset.tone = 'bad';
          box.append(li);
        }
      },
    };
  },
};

TYPES.raw = {
  name: 'All data', opts: [{ key: 'filter', type: 'text', label: 'Only fields containing' }],
  make(root, w, app) {
    const box = el('div', 'raw'), inp = el('input', 'raw-q'), scr = el('div', 'raw-list'), tb = el('div'); scr.append(tb);
    inp.type = 'search'; inp.placeholder = 'Filter fields'; inp.value = w.opts.filter || ''; inp.setAttribute('aria-label', 'Filter fields');
    box.append(inp, scr); root.append(box);
    let rows = new Map(), q = inp.value.toLowerCase(), key = '', last = 0;
    inp.addEventListener('input', () => { q = inp.value.toLowerCase(); key = ''; last = 0; });
    const walk = (v, p, out) => {
      if (Array.isArray(v)) { if (!v.length) out.push([p, '(empty)']); v.forEach((x, i) => walk(x, `${p}[${i}]`, out)); }
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], p ? p + '.' + k : k, out);
      else out.push([p, v === null ? 'no reading' : typeof v === 'number' && !Number.isInteger(v) ? String(+v.toFixed(4)) : v === '' ? '(empty)' : String(v)]);
    };
    return {
      update(f, now) {
        if (now - last < 200) return; last = now;
        const out = []; if (f) walk(f, '', out);
        const show = q ? out.filter(x => x[0].toLowerCase().includes(q)) : out, k = show.map(x => x[0]).join();
        if (k !== key || !f) {
          key = k; rows = new Map(); tb.replaceChildren();
          if (!show.length) tb.append(el('p', 'hint', f ? 'No field matches.' : 'No data yet.'));
          let sec = '';
          for (const [p] of show) {
            const s = p.split('.')[0]; if (s !== sec) { sec = s; tb.append(el('h4', '', F.humanize(s))); }
            const r = el('div', 'raw-r'), v = el('span', 'raw-v'); r.append(el('span', 'raw-k', p.slice(s.length + 1) || p), v); tb.append(r); rows.set(p, v);
          }
        }
        for (const [p, v] of show) put(rows.get(p), app.device.hide && /uec_balance|player_name/.test(p) ? 'Hidden' : v);
      },
    };
  },
};

TYPES.clock = {
  name: 'Clock', opts: [{ key: 'zone', type: 'select', label: 'Time', choices: [['local', 'Your time'], ['utc', 'UTC'], ['verse', 'In-game time']], def: 'local' }],
  make(root, w, app) {
    const box = el('div', 'readout'), v = el('span', 'readout-v'); box.append(v); root.append(box); css(box, '--len', '8');
    return {
      tick: true,
      update(f) {
        const z = w.opts.zone; let t = Date.now();
        if (z === 'verse') t = f ? F.at(f, 'game.debug.universe_time_unix_ms') : undefined;
        put(v, t ? new Date(t).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit', second: '2-digit', ...(z === 'local' || !z ? {} : { timeZone: 'UTC' }) }) : F.NONE);
      },
    };
  },
};

TYPES.note = {
  name: 'Note', opts: [{ key: 'text', type: 'area', label: 'Text' }],
  make(root, w) { root.append(el('p', 'note', w.opts.text || 'Write a note in the editor.')); return { update() {} }; },
};
