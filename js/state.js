// App state, local persistence (IndexedDB, then localStorage, then memory) and input sanitising.
import { now, clone, rid, toast, CODE_RE, CAT_RE, ID_RE, BLOB_RE, DATA_RE } from './util.js';

export const DEFAULT_CAT = 'drings';
export const blank = () => ({ v: 1, sw: {}, decks: [], cache: {}, friends: [], pub: false, name: '', cat: DEFAULT_CAT, t: 0 });

// sw: { code: [verdict, unixSeconds] } where verdict is 2 super, 1 like, -1 dislike.
// decks: own photo categories; cache: copies of other people's decks this viewer has swiped.
// Built-in catalogs (data/<id>/catalog.json) are not saved: they ship with the app.
export const app = {
  S: blank(),
  UI: { tab: 'cats', cat: DEFAULT_CAT, coCat: DEFAULT_CAT },
  Q: {},        // card queues per category
  HIST: [],     // undo stack of swiped items
  BUILTIN: new Map(), // catalogs shipped with the app, by deck id
  REMOTE: new Map(), // decks other people shared, by deck id
  LIVE: { taste: [], ready: false, err: false, slow: false },
  PN: {},       // profile names by user id
  storeMode: 'mem',
  cloud: { db: null, user: null, uid: null, assets: null, canWrite: null, status: 'local', blocked: false, pubBlocked: false, pubAt: 0 },
  hooks: {},
};

export function findDeck(id) {
  return app.BUILTIN.get(id) || app.S.decks.find((d) => d.id === id) || app.REMOTE.get(id) || app.S.cache[id] || null;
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

// Every change goes through save(): local write soon, cloud write after a pause.
export function save() {
  app.S.t = now();
  clearTimeout(localTimer);
  localTimer = setTimeout(writeLocal, 300);
  app.hooks.onSave?.();
}

// ---------- sanitising (local, cloud and pasted data are all untrusted) ----------
const str = (v, n) => String(v ?? '').slice(0, n);

export function cleanItems(a, allowData) {
  return (Array.isArray(a) ? a : []).slice(0, 400).map((x) => {
    let src = typeof x?.src === 'string' ? x.src : '';
    if (src && !(BLOB_RE.test(src) || (allowData && DATA_RE.test(src)))) src = '';
    return {
      id: str(x?.id, 12),
      src,
      label: str(x?.label, 60),
      tags: (Array.isArray(x?.tags) ? x.tags : []).slice(0, 8).map((t) => str(t, 24).toLowerCase()).filter(Boolean),
    };
  }).filter((x) => ID_RE.test(x.id));
}

export function cleanDeck(d, allowData = false) {
  if (!d || typeof d !== 'object' || !/^[a-z0-9]{4,12}$/.test(String(d.id))) return null;
  return { id: String(d.id), name: str(d.name, 40) || 'Добірка', items: cleanItems(d.items, allowData), shared: !!d.shared, t: +d.t || 0, owner: str(d.owner, 120) };
}

export function cleanPayload(p) {
  if (!p || typeof p !== 'object' || !p.c || typeof p.c !== 'object') return null;
  const o = { v: 1, n: str(p.n, 40), c: {}, ph: {} };
  const codes = (a) => (Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && CODE_RE.test(x)).slice(0, 200);
  for (const [k, c] of Object.entries(p.c).slice(0, 40)) {
    if (!CAT_RE.test(k) || !c || typeof c !== 'object') continue;
    o.c[k] = { t: str(c.t, 40) || 'Категорія', p: str(c.p, 300), l: codes(c.l), s: codes(c.s), k: Math.max(0, Math.min(1e6, Math.round(+c.k || 0))) };
  }
  if (p.ph && typeof p.ph === 'object') {
    for (const [k, v] of Object.entries(p.ph).slice(0, 400)) {
      if (CODE_RE.test(k) && Array.isArray(v)) o.ph[k] = [BLOB_RE.test(v[0]) ? v[0] : '', str(v[1], 60)];
    }
  }
  return o;
}

export function sanitize(o) {
  if (!o || typeof o !== 'object') return null;
  const r = blank();
  r.pub = !!o.pub;
  r.name = str(o.name, 40);
  r.cat = typeof o.cat === 'string' && CAT_RE.test(o.cat) ? o.cat : DEFAULT_CAT;
  r.t = +o.t || 0;
  if (o.sw && typeof o.sw === 'object') {
    for (const [k, v] of Object.entries(o.sw)) {
      if (CODE_RE.test(k) && Array.isArray(v) && [-1, 1, 2].includes(v[0])) r.sw[k] = [v[0], +v[1] || 0];
    }
  }
  if (Array.isArray(o.decks)) r.decks = o.decks.slice(0, 30).map((d) => cleanDeck(d, true)).filter(Boolean);
  if (o.cache && typeof o.cache === 'object') {
    for (const [k, d] of Object.entries(o.cache)) { const c = cleanDeck({ ...d, id: k }); if (c) r.cache[k] = c; }
  }
  if (Array.isArray(o.friends)) {
    r.friends = o.friends.slice(0, 20).map((f) => {
      const p = cleanPayload(f?.p);
      return p && { id: /^[a-z0-9]{4,12}$/.test(f.id) ? f.id : rid(8), name: str(f.name || p.n, 40) || 'Без імені', t: +f.t || 0, p };
    }).filter(Boolean);
  }
  return r;
}

// Cloud copy: photos kept only on this device are left out (their slot keeps the id).
export function remoteCopy() {
  const o = clone(app.S);
  for (const d of o.decks) for (const x of d.items) if (x.src && !BLOB_RE.test(x.src)) x.src = '';
  if (JSON.stringify(o).length > 240000) {
    const dis = Object.entries(o.sw).filter(([, v]) => v[0] < 0).sort((a, b) => a[1][1] - b[1][1]);
    for (const [k] of dis.slice(0, Math.ceil(dis.length / 2))) delete o.sw[k];
  }
  return o;
}

// After loading the cloud copy, put back device-only photos by item id.
export function patchPhotos(r, local) {
  for (const d of r.decks) {
    const ld = local.decks.find((x) => x.id === d.id);
    if (!ld) continue;
    for (const x of d.items) if (!x.src) { const m = ld.items.find((y) => y.id === x.id); if (m?.src) x.src = m.src; }
  }
}
