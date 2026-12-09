// Learning the taste: tag scores from swipes, adaptive picking, the taste profile.
import { app, findDeck } from './state.js';
import { decode, catOf, groupOf } from './catalog.js';

// Preference of one tag: sum of verdicts, shrunk toward 0 while evidence is thin.
export const pref = (e) => (e ? e.s / (e.c + 1) : 0);

export function stats(cat) {
  const w = new Map(), likes = [];
  let n = 0;
  for (const [code, [v, t]] of Object.entries(app.S.sw)) {
    if (catOf(code) !== cat) continue;
    const it = decode(code);
    if (!it) continue;
    n++;
    if (v > 0) likes.push({ code, v, t, it });
    // A dislike says less than a like: one wrong detail is enough to reject a ring.
    const val = v === 2 ? 2 : v === 1 ? 1 : -0.5;
    for (const tg of it.photo.tags || []) {
      const e = w.get(tg) || { s: 0, c: 0, l: 0 };
      e.s += val; e.c++; if (v > 0) e.l++;
      w.set(tg, e);
    }
  }
  likes.sort((a, b) => b.v - a.v || b.t - a.t);
  return { n, likes, w };
}

const score = (st, it) => (it.photo.tags || []).reduce((a, tg) => a + pref(st.w.get(tg)), 0);

function tag(it, st) {
  it.sc = score(st, it);
  it.match = st.n >= 8 && it.sc > 0.9;
  return it;
}

// Softmax pick: the more swipes, the more it leans toward what scored well.
function pickSoft(pool, st) {
  const beta = 0.8 + (Math.min(st.n, 25) / 25) * 2.2;
  const sc = pool.map((it) => score(st, it)), mx = Math.max(...sc);
  const w = sc.map((s) => Math.exp(beta * (s - mx)));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return tag(pool[i], st); }
  return tag(pool[pool.length - 1], st);
}

export function nextItem(cat, ex) {
  const deck = findDeck(cat.slice(1));
  if (!deck) return null;
  const pinned = new Set((deck.pins || []).map((p) => p.id)); // these come at their own card number, never by chance
  const pool = deck.items.filter((p) => p.src && !pinned.has(p.id)).map((p) => decode(`d${deck.id}.${p.id}`))
    .filter((it) => it && !app.S.sw[it.code] && !ex.has(it.code));
  if (!pool.length) return null;
  const st = stats(cat);
  // Explore a lot until there is something to build on, then a little, so new styles still show up.
  if (st.n < 4 || Math.random() < (st.likes.length < 3 ? 0.35 : 0.12)) return tag(pool[Math.floor(Math.random() * pool.length)], st);
  return pickSoft(pool, st);
}

export function ensureQueue(cat) {
  const q = app.Q[cat] || (app.Q[cat] = []);
  for (let i = q.length - 1; i >= 0; i--) if (app.S.sw[q[i].code] && !q[i].again) q.splice(i, 1);
  const ex = new Set(q.map((x) => x.code)), first = q.length ? 1 : 0; // q[0] may already be on screen
  while (q.length < 3) {
    const it = nextItem(cat, ex);
    if (!it) break;
    q.push(it); ex.add(it.code);
  }
  placePins(cat, q, first);
  return q;
}

// A pinned photo goes in at its card number: card of q[i] is (swiped so far) + i + 1. Someone already past
// that number gets it next, but never in place of a card already on screen (index below first).
function placePins(cat, q, first) {
  const deck = findDeck(cat.slice(1));
  if (!deck?.pins?.length || q.some((x) => x.again)) return; // not into the second look at rejected photos
  const swiped = Object.keys(app.S.sw).filter((c) => catOf(c) === cat).length;
  for (const p of deck.pins) {
    const code = `d${deck.id}.${p.id}`;
    if (app.S.sw[code] || q.some((x) => x.code === code)) continue;
    const i = Math.max(p.pos - 1 - swiped, first);
    if (i > 2) continue; // not its turn yet
    const it = decode(code);
    if (it) q.splice(Math.min(i, q.length), 0, tag(it, stats(cat)));
  }
}

// Disliked photos shown once more, closest to the taste first. Their verdicts stay until swiped again.
export function againQueue(cat) {
  const st = stats(cat);
  return Object.entries(app.S.sw).filter(([code, v]) => v[0] < 0 && catOf(code) === cat)
    .map(([code]) => decode(code)).filter((it) => it?.photo.src)
    .map((it) => Object.assign(tag(it, st), { again: true }))
    .sort((a, b) => b.sc - a.sc);
}

// Profile: per group (metal, stone, style...) the best-liked tag, like-rate bars, the favourite and a suggestion.
export function profile(cat) {
  const st = stats(cat), deck = findDeck(cat.slice(1));
  const r = { st, top: [], bad: [], bars: [], ideal: null, next: null, text: '' };
  const by = new Map();
  for (const [k, e] of st.w) {
    const g = groupOf(deck, k);
    if (!by.has(g)) by.set(g, []);
    by.get(g).push({ k, e, p: pref(e) });
  }
  const order = [...(deck?.order || []), ...[...by.keys()].filter((g) => !(deck?.order || []).includes(g))];
  for (const g of order) {
    const arr = (by.get(g) || []).sort((a, b) => b.p - a.p || b.e.l - a.e.l);
    if (!arr.length) continue;
    const loose = g === 'Мітки'; // free tags of own decks: several may stand out
    const picked = arr.slice(0, loose ? 5 : 1).filter((x) => x.p >= 0.3 && x.e.l >= 2 && !deck?.quiet?.has(x.k));
    // Or what nearly every liked item shares, even if some rejected ones had it too.
    const common = arr.find((x) => st.likes.length >= 3 && x.e.l / st.likes.length >= 0.75 && !deck?.quiet?.has(x.k));
    if (!picked.length && common) picked.push(common);
    r.top.push(...picked.map((x) => x.k));
    for (const x of arr) if (x.p <= -0.3 && x.e.c >= 3 && !x.e.l && !deck?.quiet?.has(x.k)) r.bad.push(x.k);
    const rows = arr.filter((x) => x.e.l > 0 && !deck?.quiet?.has(x.k)).slice(0, loose ? 6 : 2).map((x) => ({ label: x.k, rate: x.e.l / x.e.c, l: x.e.l, c: x.e.c }));
    if (rows.length) r.bars.push({ n: g, rows });
  }
  if (st.likes.length) {
    r.ideal = st.likes.reduce((b, x) => (score(st, x.it) + x.v > score(st, b.it) + b.v ? x : b)).it;
    // The best match not swiped yet: something to look at next.
    if (st.n >= 8 && deck) {
      let best = null, bs = -Infinity;
      for (const p of deck.items) {
        const code = `d${deck.id}.${p.id}`;
        if (app.S.sw[code] || !p.src) continue;
        const it = decode(code), s = score(st, it);
        if (s > bs) { bs = s; best = it; }
      }
      if (best && bs > 0.5) r.next = best;
    }
  }
  r.bad = r.bad.slice(0, 5);
  r.text = r.top.join(' · ');
  return r;
}

export function allCats() {
  const a = [...app.BUILTIN.values()].map((d) => ({ k: 'd' + d.id, title: d.name, builtin: true }));
  for (const d of app.S.decks) a.push({ k: 'd' + d.id, title: d.name, own: true });
  return a;
}

export const catTitle = (k) => allCats().find((c) => c.k === k)?.title || 'Добірка';
