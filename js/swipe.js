// Drag/swipe handling for one card element, using pointer events (works for
// touch, mouse and pen alike).
//
// opts:
//   canSwipe()        -> boolean   (false until the card is flipped)
//   allowUp()         -> boolean   (3-option mode)
//   onTap()
//   onProgress(dir, strength 0..1)  dir: 'left' | 'right' | 'up' | null
//   onSwipe(dir)      called after the fly-out animation finishes

const TAP_SLOP = 8; // px of movement still counted as a tap
const LIFT = 1.04; // scale while the card is held

export function attachSwipe(el, opts) {
  let start = null;
  let dragging = false;
  let samples = [];

  const reset = () => {
    start = null;
    dragging = false;
    samples = [];
  };

  let free = false; // true when this drag can grade (card is flipped)

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || el.dataset.flying) return;
    start = { x: e.clientX, y: e.clientY };
    samples = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    free = opts.canSwipe();
    // "Pick up" the card: it lifts slightly and its shadow grows.
    el.classList.add('lifted');
    el.style.transform = `scale(${LIFT})`;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
  });

  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (samples.length > 6) samples.shift();
    if (!dragging) {
      if (Math.hypot(dx, dy) < TAP_SLOP) return;
      dragging = true;
      el.classList.add('dragging');
    }
    if (free) {
      el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx * 0.06}deg) scale(${LIFT})`;
      const { dir, strength } = classify(dx, dy, 0, 0);
      opts.onProgress(dir, strength);
    } else {
      // Not revealed yet: the card moves, but stiffly, and springs back.
      const damp = (d) => Math.sign(d) * Math.min(Math.abs(d) * 0.3, 60);
      el.style.transform = `translate(${damp(dx)}px, ${damp(dy)}px) rotate(${damp(dx) * 0.05}deg) scale(${LIFT})`;
    }
  });

  const finish = (e, cancelled) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const wasDragging = dragging;
    const first = samples[0];
    const dt = Math.max(1, e.timeStamp - first.t);
    const vx = (e.clientX - first.x) / dt;
    const vy = (e.clientY - first.y) / dt;
    reset();
    el.classList.remove('dragging', 'lifted');

    if (!wasDragging) {
      el.style.transform = '';
      if (!cancelled && Math.hypot(dx, dy) < TAP_SLOP) opts.onTap();
      return;
    }
    const { dir, commit } = classify(dx, dy, vx, vy);
    if (!cancelled && free && commit) {
      flyOut(el, dir, dx, dy).then(() => opts.onSwipe(dir));
    } else {
      el.style.transform = '';
      opts.onProgress(null, 0);
    }
  };

  el.addEventListener('pointerup', (e) => finish(e, false));
  el.addEventListener('pointercancel', (e) => finish(e, true));

  function classify(dx, dy, vx, vy) {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (opts.allowUp() && -dy > Math.abs(dx)) {
      const strength = Math.min(1, -dy / (h * 0.3));
      const commit = -dy > h * 0.3 || (vy < -0.6 && -dy > 40);
      return { dir: 'up', strength, commit };
    }
    if (Math.abs(dx) >= Math.abs(dy) * 0.6) {
      const dir = dx < 0 ? 'left' : 'right';
      const strength = Math.min(1, Math.abs(dx) / (w * 0.35));
      const commit = Math.abs(dx) > w * 0.35 || (Math.abs(vx) > 0.6 && Math.abs(dx) > 40 && Math.sign(vx) === Math.sign(dx));
      return { dir, strength, commit };
    }
    return { dir: null, strength: 0, commit: false };
  }
}

// Animate the card off-screen in a direction. Also used by buttons and keys.
export function flyOut(el, dir, fromX = 0, fromY = 0) {
  el.dataset.flying = '1';
  const W = window.innerWidth;
  const H = window.innerHeight;
  let x = fromX;
  let y = fromY;
  if (dir === 'left') x = -W * 1.1;
  if (dir === 'right') x = W * 1.1;
  if (dir === 'up') y = -H * 1.1;
  const rot = dir === 'up' ? 0 : x * 0.04;
  el.style.transition = 'transform 0.32s cubic-bezier(.4,.1,.8,.4), opacity 0.32s';
  // Force the current position to apply before animating away from it.
  void el.offsetWidth;
  el.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg)`;
  el.style.opacity = '0';
  return new Promise((resolve) => setTimeout(resolve, 300));
}
