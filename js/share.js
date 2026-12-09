// Results as a compact code that fits in a chat message (inside a link to the site), and back.
import { app, cleanPayload } from './state.js';
import { stats, profile, allCats } from './engine.js';
import { pl, fmtSize } from './util.js';

export function payload() {
  const c = {}, ph = {};
  for (const { k, title } of allCats()) {
    const st = stats(k);
    if (!st.n) continue;
    c[k] = {
      t: title,
      p: profile(k).text,
      l: st.likes.filter((x) => x.v === 1).slice(0, 80).map((x) => x.code),
      s: st.likes.filter((x) => x.v === 2).slice(0, 40).map((x) => x.code),
      k: st.n,
    };
    if (!app.BUILTIN.has(k.slice(1))) { // own decks: the photos stay on this phone, their captions travel with the code
      for (const x of st.likes.slice(0, 120)) ph[x.code] = ['', (x.it.photo?.label || '').slice(0, 60)];
    }
  }
  return { v: 1, n: (app.S.name || '').slice(0, 40), z: app.S.size, c, ph };
}

const b64u = {
  enc(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const b = atob(s), u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  },
};

async function pipe(u8, stream) {
  const out = new Blob([u8]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function pack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (globalThis.CompressionStream) {
    try { return 'SMK1z.' + b64u.enc(await pipe(raw, new CompressionStream('deflate-raw'))); } catch { /* plain below */ }
  }
  return 'SMK1.' + b64u.enc(raw);
}

export async function unpack(text) {
  const at = String(text).indexOf('SMK1');
  if (at < 0) throw new Error('code');
  const m = String(text).slice(at).replace(/\s+/g, '').match(/^SMK1(z?)\.([A-Za-z0-9_-]{8,})/);
  if (!m) throw new Error('code');
  let u = b64u.dec(m[2]);
  if (m[1]) {
    if (!globalThis.DecompressionStream) throw new Error('old');
    u = await pipe(u, new DecompressionStream('deflate-raw'));
  }
  const p = cleanPayload(JSON.parse(new TextDecoder().decode(u)));
  if (!p) throw new Error('code');
  return p;
}

export async function shareText() {
  const p = payload(), cats = Object.values(p.c);
  if (!cats.length) return '';
  const lines = [`Мої смаки${p.n ? ' — ' + p.n : ''}`];
  if (p.z) lines.push(`Розмір каблучки: ${fmtSize(p.z)}`);
  for (const c of cats) lines.push(`${c.t}: ${c.p || 'профіль ще формується'} (${pl(c.l.length + c.s.length, 'вподобання', 'вподобання', 'вподобань')})`);
  lines.push('', 'Уся колекція з фото тут:', shareLink(await pack(p)));
  return lines.join('\n');
}

// The site's address with the results after #r=. The part after # never reaches the server.
export const shareLink = (code) => location.origin + location.pathname + '#r=' + code;

// A results code in the address the page was opened with, or ''.
export function linkCode() {
  const m = location.hash.match(/^#r=(SMK1z?\.[A-Za-z0-9_-]{8,})/);
  return m ? m[1] : '';
}
