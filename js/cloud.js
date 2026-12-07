// Optional sync through the claude.ai artifact runtime: private state per person,
// published tastes and shared photo decks. Everything works without it.
import { app, saveLocalNow, sanitize, cleanPayload, cleanDeck, remoteCopy, patchPhotos } from './state.js';
import { payload } from './share.js';
import { now, clone, toast, BLOB_RE } from './util.js';

const LABEL = { local: 'На пристрої', wait: 'Синхронізація…', ok: 'Збережено в акаунті', off: 'Без збереження' };
let pushTimer = null, writing = false, dirty = false, lastTaste, lastDecks;

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export function setSync(s) {
  app.cloud.status = s;
  const el = document.getElementById('sync');
  el.className = 'sync ' + s;
  el.querySelector('span').textContent = LABEL[s] || '';
}

export async function connect() {
  const C = app.cloud;
  if (!window.claude?.use) { setSync(app.storeMode === 'mem' ? 'off' : 'local'); return; }
  setSync('wait');
  try { [C.db, C.user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); } catch { /* absent */ }
  try { C.assets = await window.claude.use('assets'); } catch { /* absent */ }
  if (C.user) {
    try { C.uid = await C.user.id(); } catch { /* no id */ }
    try { C.canWrite = await C.user.can('data.write'); } catch { /* unknown */ }
  }
  if (!C.db) { setSync('local'); app.hooks.refreshSoft?.(); return; }
  subscribe();
  if (!C.uid || C.canWrite === false) { C.blocked = true; setSync('local'); app.hooks.refreshSoft?.(); return; }
  try {
    const snap = await withTimeout(C.db.doc(`data/users/${C.uid}/state`).get(), 10000);
    const r = snap.exists ? sanitize(snap.data()) : null;
    if (r && r.t > app.S.t) {
      patchPhotos(r, app.S);
      app.S = r; app.Q = {}; app.HIST = [];
      saveLocalNow();
      app.hooks.refreshAll?.();
    }
    setSync('ok');
    if (!r || app.S.t > r.t) pushRemote();
  } catch { setSync('local'); }
  app.hooks.refreshSoft?.();
}

export function queueRemote() {
  const C = app.cloud;
  if (!C.db || !C.uid || C.blocked) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushRemote, 2500);
}

async function pushRemote() {
  const C = app.cloud;
  if (writing) { dirty = true; return; }
  writing = true; dirty = false; setSync('wait');
  try {
    await C.db.doc(`data/users/${C.uid}/state`).set(remoteCopy());
    setSync('ok');
  } catch (e) {
    if (e?.code === 'invalid_argument') C.blocked = true;
    else if (e?.code === 'quota_exceeded') toast('Сховище заповнене: частина даних лише на пристрої');
    setSync('local');
  }
  await pushShared();
  writing = false;
  if (dirty) queueRemote();
}

// Published taste (taste/<uid>) and shared photo decks (decks/<uid>): written only when they change.
async function pushShared() {
  const C = app.cloud;
  if (C.pubBlocked) return;
  try {
    const taste = app.S.pub ? JSON.stringify(payload()) : null;
    if (taste !== lastTaste) {
      const ref = C.db.doc(`taste/${C.uid}`);
      if (taste) await ref.set({ ...JSON.parse(taste), t: now() });
      else await ref.delete();
      lastTaste = taste;
      C.pubAt = taste ? Date.now() : 0;
      app.hooks.refreshSoft?.();
    }
    const decks = app.S.decks.filter((d) => d.shared).map((d) => ({
      id: d.id, name: d.name, t: d.t,
      items: d.items.filter((x) => BLOB_RE.test(x.src)).map((x) => ({ id: x.id, src: x.src, label: x.label, tags: x.tags })),
    })).filter((d) => d.items.length);
    const body = decks.length ? JSON.stringify(decks) : null;
    if (body !== lastDecks) {
      const ref = C.db.doc(`decks/${C.uid}`);
      if (body) await ref.set({ decks, t: now() });
      else await ref.delete();
      lastDecks = body;
    }
  } catch (e) {
    if (e?.code === 'invalid_argument') { C.pubBlocked = true; app.hooks.refreshSoft?.(); }
  }
}

function subscribe() {
  const C = app.cloud;
  const slow = setTimeout(() => { app.LIVE.slow = true; app.hooks.refreshSoft?.(); }, 10000);
  C.db.collection('taste').onSnapshot((snap) => {
    if (!snap.metadata.fromCache) { clearTimeout(slow); app.LIVE.slow = false; }
    app.LIVE.taste = snap.docs.filter((d) => d.id !== C.uid).map((d) => ({ id: d.id, p: cleanPayload(d.data()) })).filter((x) => x.p);
    app.LIVE.ready = true;
    resolveNames();
    app.hooks.refreshSoft?.();
  }, () => { clearTimeout(slow); app.LIVE.err = true; app.hooks.refreshSoft?.(); });

  C.db.collection('decks').onSnapshot((snap) => {
    app.REMOTE.clear();
    for (const d of snap.docs) {
      if (d.id === C.uid) continue;
      const arr = d.data()?.decks;
      if (!Array.isArray(arr)) continue;
      for (const x of arr.slice(0, 20)) {
        const c = cleanDeck(x);
        if (c && c.items.length) { c.owner = d.id; app.REMOTE.set(c.id, c); }
      }
    }
    for (const [id, d] of app.REMOTE) if (app.S.cache[id]) app.S.cache[id] = clone(d);
    resolveNames();
    app.hooks.refreshSoft?.();
  }, () => { /* decks stay as they were */ });
}

async function resolveNames() {
  const U = app.cloud.user;
  if (!U?.profiles) return;
  const ids = [...new Set([...app.LIVE.taste.map((x) => x.id), ...[...app.REMOTE.values()].map((d) => d.owner)])].filter((i) => i && !(i in app.PN));
  if (!ids.length) return;
  try {
    const ps = await U.profiles(ids);
    for (const i of ids) app.PN[i] = ps?.[i]?.name || '';
    app.hooks.refreshSoft?.();
  } catch { /* names stay unknown */ }
}
