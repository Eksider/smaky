// Small shared helpers. No DOM state lives here except the toast.

export const $ = (s) => document.querySelector(s);

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const f1 = (n) => Math.round(n * 10) / 10;
export const now = () => Math.round(Date.now() / 1000);
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const lc = (s) => (/^[A-Z]/.test(s) ? s : s.toLowerCase());
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function rid(n = 8) {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (const x of crypto.getRandomValues(new Uint8Array(n))) s += a[x % 36];
  return s;
}

// Ukrainian plural: pl(5, 'вподобання', 'вподобання', 'вподобань') -> "5 вподобань"
export function pl(n, one, few, many) {
  const m = n % 10, h = n % 100;
  const w = m === 1 && h !== 11 ? one : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? few : many;
  return `${n} ${w}`;
}

// Item code: "d<deck>.<item>", e.g. "drings.4eb6f686". Deck ids: built-in catalogs and own decks alike.
export const CODE_RE = /^d[a-z0-9]{4,12}\.[a-z0-9]{3,12}$/;
export const CAT_RE = /^d[a-z0-9]{4,12}$/;
export const PATH_RE = /^data\/[a-z0-9_-]+\/(img|hd|px)\/[a-z0-9_-]+\.(webp|jpe?g|png)$/;
export const ID_RE = /^[a-z0-9]{3,12}$/;
export const DATA_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

// Ring size: inner diameter in millimetres, the Ukrainian scale, in steps of half a size.
export const SIZES = Array.from({ length: 21 }, (_, i) => 14 + i / 2);
export const validSize = (v) => { const n = +v; return v != null && Number.isFinite(n) && n >= 14 && n <= 24 && Number.isInteger(n * 2) ? n : null; };
export const fmtSize = (n) => String(n).replace('.', ',');

let toastTimer;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2400);
}
