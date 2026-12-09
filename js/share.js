// Results as a compact code that fits in a chat message (inside a link to the site), and back.
// A short link keeps the code on the server (Firestore, collection r) and only a random id in the link.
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
  text = String(text);
  if (text.indexOf('SMK1') < 0) { // a short link, or just its id
    const m = text.match(SHORT_IN_TEXT) || text.trim().match(/^([A-Za-z0-9]{10})$/);
    if (!m) throw new Error('code');
    text = await fetchShort(m[1]);
  }
  const at = text.indexOf('SMK1');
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

// make: put the results on the server for a short link (only when the message is really copied).
// Without it, the short link is shown only if one was already made for exactly these results.
export async function shareText(make = false) {
  const p = payload(), cats = Object.values(p.c);
  if (!cats.length) return '';
  const lines = [`Мої смаки${p.n ? ' — ' + p.n : ''}`];
  if (p.z) lines.push(`Розмір каблучки: ${fmtSize(p.z)}`);
  for (const c of cats) lines.push(`${c.t}: ${c.p || 'профіль ще формується'} (${pl(c.l.length + c.s.length, 'вподобання', 'вподобання', 'вподобань')})`);
  const code = await pack(p), short = await shortLink(code, make);
  lines.push('', 'Уся колекція з фото тут:', short || (make ? shareLink(code) : '(посилання з’явиться, коли натиснеш «Скопіювати повідомлення»)'));
  return lines.join('\n');
}

// The site's address with the results after #r=. The part after # never reaches the server.
export const shareLink = (code) => location.origin + location.pathname + '#r=' + code;

// A results code (or short id) in the address the page was opened with, or ''.
export function linkCode() {
  const m = location.hash.match(/^#r=(SMK1z?\.[A-Za-z0-9_-]{8,}|[A-Za-z0-9]{10}$)/);
  return m ? m[1] : '';
}

// Short links. The web config of a Firebase project is public by design; firestore.rules lets anyone
// read one result by its id and add new ones, but not list, change or delete them.
const FS = 'https://firestore.googleapis.com/v1/projects/smaky-43a62/databases/(default)/documents';
const KEY = 'AIzaSyC67tYJiPoY_XSvXb0Xy7WcxILEeZwAjPw';
const SHORT_IN_TEXT = /#r=([A-Za-z0-9]{10})(?![A-Za-z0-9_.-])/;
const CACHE = 'smaky.short';

function newId() {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', out = [];
  while (out.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 10) out.push(abc[b % 62]);
  return out.join('');
}

async function call(url, opt) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try { return await fetch(url, { ...opt, signal: ctl.signal }); } finally { clearTimeout(t); }
}

async function shortLink(code, make) {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { /* none */ }
  if (c?.code === code && /^[A-Za-z0-9]{10}$/.test(c.id)) return shareLink(c.id);
  if (!make || code.length > 19000) return '';
  for (let i = 0; i < 2; i++) { // a second try only if the random id was taken
    const id = newId();
    try {
      const r = await call(`${FS}:commit?key=${KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes: [{
          update: { name: `projects/smaky-43a62/databases/(default)/documents/r/${id}`, fields: { d: { stringValue: code } } },
          updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        }] }),
      });
      if (r.ok) {
        try { localStorage.setItem(CACHE, JSON.stringify({ code, id })); } catch { /* still fine for now */ }
        return shareLink(id);
      }
      if (r.status !== 409 && r.status !== 400) return '';
    } catch { return ''; } // offline or blocked: the long link does the job
  }
  return '';
}

async function fetchShort(id) {
  let r;
  try { r = await call(`${FS}/r/${id}?key=${KEY}`); } catch { throw new Error('net'); }
  if (r.status === 404) throw new Error('gone');
  if (!r.ok) throw new Error('net');
  const d = (await r.json())?.fields?.d?.stringValue || '';
  if (!/^SMK1z?\.[A-Za-z0-9_-]{8,}$/.test(d)) throw new Error('code');
  return d;
}
