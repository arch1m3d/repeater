// Only in the touch panel. The page gets no real clicks there: Repeater's own window on top takes the
// touches, so that the game keeps the keyboard, and hands them over here. This turns them into the usual events.

const fingers = new Map(), hot = '.k, #decks button, .p-k, .btn, .chk, label, #dismiss';

function fire(node, type, f, more) { node.dispatchEvent(new PointerEvent(type, { bubbles: type !== 'pointerleave', cancelable: true, composed: true, clientX: f.x, clientY: f.y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: f.id, pointerType: 'touch', isPrimary: true, ...more })); }
function scroller(n) { for (; n && n !== document.body; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n; return null; }
function release(f) { f.hot?.classList.remove('touched'); fingers.delete(f.id); }

function glide(box, v) { let last = performance.now(); const step = t => { const d = Math.min(40, t - last); last = t; box.scrollTop -= v * d; v *= .996 ** d; if (Math.abs(v) > .03 && !box.held) requestAnimationFrame(step); }; requestAnimationFrame(step); }

export function handle({ k, id, x, y }) {
  const px = x * innerWidth, py = y * innerHeight, t = performance.now();
  if (k === 'down') {
    const n = document.elementFromPoint(px, py) || document.body, f = { id, n, x: px, y: py, x0: px, y0: py, t, v: 0, box: scroller(n), hot: n.closest(hot) };
    fingers.set(id, f); f.hot?.classList.add('touched'); if (f.box) f.box.held = true; fire(n, 'pointerdown', f); return;
  }
  const f = fingers.get(id); if (!f) return; const dy = py - f.y; f.x = px; f.y = py;
  if (k === 'move') {
    if (!f.moved && Math.hypot(px - f.x0, py - f.y0) > innerHeight * .022) { f.moved = true; if (f.box) { f.hot?.classList.remove('touched'); fire(f.n, 'pointercancel', f); } }
    if (f.moved && f.box) { f.box.scrollTop -= dy; f.v = .6 * f.v + .4 * dy / Math.max(1, t - f.t); } f.t = t;
    if (!f.box && f.hot && !f.left && !f.hot.contains(document.elementFromPoint(px, py))) { f.left = true; f.hot.classList.remove('touched'); fire(f.hot, 'pointerleave', f); }
    fire(f.n, 'pointermove', f); return;
  }
  release(f); if (f.box) f.box.held = false; if (k === 'cancel') { fire(f.n, 'pointercancel', f); return; }
  fire(f.n, 'pointerup', f); if (f.moved && f.box) { if (t - f.t < 60) glide(f.box, f.v); return; } if (f.left || !f.n.isConnected) return;
  const sel = f.n.closest('label')?.querySelector('select') || f.n.closest('select'); // a list cannot open without the focus: each touch takes the next entry
  if (sel) { sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length; sel.dispatchEvent(new Event('change', { bubbles: true })); return; }
  f.n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, clientX: px, clientY: py, detail: 1 }));
}

export function start(D) {
  document.title = 'Repeater touch panel'; document.body.dataset.touch = '1'; const host = window.chrome?.webview; let touches = 0;
  if (host) {
    host.addEventListener('message', e => { if (e.data.k === 'down') touches++; handle(e.data); });
    let data = 0; D.on.frame.push(() => { data++; });
    let n = 0, from = performance.now(), last = from, slowest = 0; host.postMessage({ fps: 0, touches: 0, slowest: 0 }); // for panel.log: does it still draw while the game runs?
    const count = t => { n++; slowest = Math.max(slowest, t - last); last = t; requestAnimationFrame(count); }; requestAnimationFrame(count);
    setInterval(() => { const t = performance.now(); host.postMessage({ fps: n * 1000 / (t - from), data: data * 1000 / (t - from), game: D.raw('game.debug.fps') || 0, touches, slowest: Math.max(slowest, t - last) }); n = 0; data = 0; from = t; slowest = 0; }, 5000);
  }
  const old = document.querySelector('#p-full'), b = old.cloneNode(); b.id = 'p-close'; b.hidden = false; b.textContent = 'Close panel'; old.hidden = true; old.after(b);
  b.onclick = () => fetch('/api/panel', { method: 'POST', headers: { 'X-Repeater': '1', 'Content-Type': 'application/json' }, body: '{"on":false}' }).catch(() => {});
}
