// App state, local persistence (IndexedDB, then localStorage, then memory) and input sanitising.
import { now, clone, rid, toast, validSize, CODE_RE, CAT_RE, ID_RE, DATA_RE } from './util.js';

export const DEFAULT_CAT = 'drings';
export const blank = () => ({ v: 1, sw: {}, decks: [], friends: [], name: '', size: null, cat: DEFAULT_CAT, t: 0, bk: null });

// sw: { code: [verdict, unixSeconds] } where verdict is 2 super, 1 like, -1 dislike.
// decks: own photo categories (photos kept on this device); friends: results opened from a code.
// size: ring size (see SIZES), asked before results can be sent.
// bk: { t, n } time and number of ratings of the last saved backup file.
// Built-in catalogs (data/<id>/catalog.json) are not saved: they ship with the app.
export const app = {
  S: blank(),
  UI: { tab: 'cats', cat: DEFAULT_CAT, coCat: DEFAULT_CAT },
  Q: {},        // card queues per category
  HIST: [],     // undo stack: { it, prev } — the swiped item and the verdict it had before (re-shown items)
  BUILTIN: new Map(), // catalogs shipped with the app, by deck id
  storeMode: 'mem',
  hooks: {},
};

export function findDeck(id) {
  return app.BUILTIN.get(id) || app.S.decks.find((d) => d.id === id) || null;
}

// ---------- local storage ----------
let idbP = null;
function idb() {
  return idbP || (idbP = new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('idb timeout')), 2000);
    try {
      const r = indexedDB.open('smaky', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { clearTimeout(t); res(r.result); };
      r.onerror = () => { clearTimeout(t); rej(r.error); };
    } catch (e) { clearTimeout(t); rej(e); }
  }));
}
const idbGet = (k) => idb().then((d) => new Promise((res, rej) => {
  const q = d.transaction('kv').objectStore('kv').get(k);
  q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
}));
const idbSet = (k, v) => idb().then((d) => new Promise((res, rej) => {
  const tx = d.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(v, k);
  tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
}));

export async function loadLocal() {
  let v = null;
  try { v = await idbGet('state'); app.storeMode = 'idb'; } catch { /* fall through */ }
  if (!v) {
    try {
      const s = localStorage.getItem('smaky.v1');
      if (app.storeMode === 'mem') app.storeMode = 'ls';
      if (s) v = JSON.parse(s);
    } catch { /* storage blocked */ }
  }
  return v ? sanitize(v) : null;
}

async function writeLocal() {
  const snap = clone(app.S);
  if (app.storeMode === 'idb') {
    try { await idbSet('state', snap); return; } catch { app.storeMode = 'ls'; }
  }
  if (app.storeMode === 'ls') {
    try { localStorage.setItem('smaky.v1', JSON.stringify(snap)); } catch { toast('На пристрої не вистачає місця для збереження'); }
  }
}

let localTimer = null;
export function saveLocalNow() { clearTimeout(localTimer); writeLocal(); }

// Every change goes through save(): written to the device after a short pause.
export function save() {
  app.S.t = now();
  clearTimeout(localTimer);
  localTimer = setTimeout(writeLocal, 300);
  app.hooks.onSave?.();
}

// ---------- sanitising (saved, restored and pasted data are all untrusted) ----------
const str = (v, n) => String(v ?? '').slice(0, n);

export function cleanItems(a) {
  return (Array.isArray(a) ? a : []).slice(0, 400).map((x) => {
    const src = typeof x?.src === 'string' && DATA_RE.test(x.src) ? x.src : '';
    return {
      id: str(x?.id, 12),
      src,
      label: str(x?.label, 60),
      tags: (Array.isArray(x?.tags) ? x.tags : []).slice(0, 8).map((t) => str(t, 24).toLowerCase()).filter(Boolean),
    };
  }).filter((x) => ID_RE.test(x.id));
}

export function cleanDeck(d) {
  if (!d || typeof d !== 'object' || !/^[a-z0-9]{4,12}$/.test(String(d.id))) return null;
  return { id: String(d.id), name: str(d.name, 40) || 'Добірка', items: cleanItems(d.items), t: +d.t || 0 };
}

export function cleanPayload(p) {
  if (!p || typeof p !== 'object' || !p.c || typeof p.c !== 'object') return null;
  const o = { v: 1, n: str(p.n, 40), z: validSize(p.z), c: {}, ph: {} };
  const codes = (a) => (Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && CODE_RE.test(x)).slice(0, 200);
  for (const [k, c] of Object.entries(p.c).slice(0, 40)) {
    if (!CAT_RE.test(k) || !c || typeof c !== 'object') continue;
    o.c[k] = { t: str(c.t, 40) || 'Категорія', p: str(c.p, 300), l: codes(c.l), s: codes(c.s), k: Math.max(0, Math.min(1e6, Math.round(+c.k || 0))) };
  }
  if (p.ph && typeof p.ph === 'object') { // captions of photos from someone's own deck (the photos stay on their phone)
    for (const [k, v] of Object.entries(p.ph).slice(0, 400)) {
      if (CODE_RE.test(k) && Array.isArray(v)) o.ph[k] = ['', str(v[1], 60)];
    }
  }
  return o;
}

export function sanitize(o) {
  if (!o || typeof o !== 'object') return null;
  const r = blank();
  r.name = str(o.name, 40);
  r.size = validSize(o.size);
  if (o.bk && typeof o.bk === 'object') r.bk = { t: +o.bk.t || 0, n: Math.max(0, Math.round(+o.bk.n || 0)) };
  r.cat = typeof o.cat === 'string' && CAT_RE.test(o.cat) ? o.cat : DEFAULT_CAT;
  r.t = +o.t || 0;
  if (o.sw && typeof o.sw === 'object') {
    for (const [k, v] of Object.entries(o.sw)) {
      if (CODE_RE.test(k) && Array.isArray(v) && [-1, 1, 2].includes(v[0])) r.sw[k] = [v[0], +v[1] || 0];
    }
  }
  if (Array.isArray(o.decks)) r.decks = o.decks.slice(0, 30).map(cleanDeck).filter(Boolean);
  if (Array.isArray(o.friends)) {
    r.friends = o.friends.slice(0, 20).map((f) => {
      const p = cleanPayload(f?.p);
      return p && { id: /^[a-z0-9]{4,12}$/.test(f.id) ? f.id : rid(8), name: str(f.name || p.n, 40) || 'Без імені', t: +f.t || 0, p };
    }).filter(Boolean);
  }
  return r;
}
