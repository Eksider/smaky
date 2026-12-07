// Full-screen photo with zoom: pinch or double-tap on a phone, wheel or double-click on a computer.
// Shows the photo only, no tags. Opens the bigger picture (hd) when the catalog has one.
import { artOf, titleOf } from '../catalog.js';
import { esc } from '../util.js';
import { IC } from './icons.js';

const MAX = 5;
let root = null, lastFocus = null, onResize = null;

export const viewerOpen = () => !!root;

export function closeViewer() {
  if (!root) return;
  root.remove();
  root = null;
  removeEventListener('resize', onResize);
  lastFocus?.focus?.({ preventScroll: true });
}

export function openViewer(it) {
  if (!it?.photo) return;
  closeViewer();
  lastFocus = document.activeElement;
  const p = it.photo;
  root = document.createElement('div');
  root.className = 'viewer';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', titleOf(it));
  root.innerHTML = `<div class="vw-stage"><div class="vw-pic">${artOf({ ...it, photo: { ...p } })}</div></div>` +
    `<div class="vw-bar"><p>${esc(titleOf(it))}</p><button class="x" data-vw-close aria-label="Закрити">${IC.x}</button></div>` +
    `<p class="vw-hint">Розведи пальці або торкнись двічі, щоб збільшити</p>`;
  document.body.append(root);
  root.querySelector('[data-vw-close]').focus({ preventScroll: true });
  root.querySelector('[data-vw-close]').addEventListener('click', closeViewer);
  const img = root.querySelector('.vw-pic img');
  if (img) {
    img.loading = 'eager';
    if (p.hd) { // swap in the bigger picture once it has arrived
      const big = new Image();
      big.onload = () => { if (img.isConnected) img.src = p.hd; };
      big.src = p.hd;
    }
  }
  zoom(root.querySelector('.vw-stage'), root.querySelector('.vw-pic'));
}

// translate(x, y) scale(s) around the picture's centre; the picture never leaves its frame.
function zoom(stage, pic) {
  let s = 1, x = 0, y = 0;
  const pts = new Map();
  let pinch = null, pan = null, lastTap = 0, lastXY = [0, 0], moved = false;

  const center = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const clamp = () => {
    s = Math.min(MAX, Math.max(1, s));
    const mx = (pic.offsetWidth * (s - 1)) / 2, my = (pic.offsetHeight * (s - 1)) / 2;
    x = Math.min(mx, Math.max(-mx, x));
    y = Math.min(my, Math.max(-my, y));
  };
  const paint = (ease) => {
    pic.style.transition = ease ? 'transform .22s ease-out' : 'none';
    pic.style.transform = `translate(${x}px,${y}px) scale(${s})`;
    root?.classList.toggle('zoomed', s > 1.01);
  };
  // Zoom to s2 keeping the screen point (px, py) still.
  const zoomAt = (s2, px, py, ease) => {
    const [cx, cy] = center(), k = Math.min(MAX, Math.max(1, s2)) / s;
    x = (px - cx) - ((px - cx) - x) * k;
    y = (py - cy) - ((py - cy) - y) * k;
    s *= k;
    clamp(); paint(ease);
  };

  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    moved = false;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x, y };
      pan = null;
    } else if (pts.size === 1) pan = { sx: e.clientX, sy: e.clientY, x, y };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [cx, cy] = center(), k = Math.min(MAX, Math.max(1, (pinch.s * d) / pinch.d)) / pinch.s;
      s = pinch.s * k;
      x = (mid[0] - cx) - ((pinch.mid[0] - cx) - pinch.x) * k;
      y = (mid[1] - cy) - ((pinch.mid[1] - cy) - pinch.y) * k;
      clamp(); paint(false);
      moved = true;
    } else if (pan) {
      const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      if (s > 1) { x = pan.x + dx; y = pan.y + dy; clamp(); paint(false); }
    }
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 1) { const [q] = [...pts.values()]; pan = { sx: q[0], sy: q[1], x, y }; return; }
    if (pts.size) return;
    pan = null;
    if (s < 1.05) { s = 1; x = y = 0; paint(true); }
    if (moved || e.type === 'pointercancel') return;
    const t = Date.now(), near = Math.hypot(e.clientX - lastXY[0], e.clientY - lastXY[1]) < 30;
    if (t - lastTap < 320 && near) { // double tap: zoom in where tapped, or back out
      lastTap = 0;
      if (s > 1.01) { s = 1; x = y = 0; paint(true); }
      else zoomAt(2.6, e.clientX, e.clientY, true);
      return;
    }
    lastTap = t; lastXY = [e.clientX, e.clientY];
    // A single tap outside the picture closes the viewer (after the double-tap window).
    if (s <= 1.01 && !pic.contains(e.target)) setTimeout(() => { if (lastTap === t) closeViewer(); }, 330);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(s * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY, false);
    if (s < 1.02) { s = 1; x = y = 0; paint(false); }
  }, { passive: false });
  onResize = () => { clamp(); paint(false); };
  addEventListener('resize', onResize);
}
