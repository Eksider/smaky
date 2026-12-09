// Photo catalogs, item codes and how an item is shown. Every item is a real photo.
import { app, findDeck } from './state.js';
import { esc, PATH_RE, ID_RE } from './util.js';

// Catalogs shipped with the app. To add one: build data/<id>/ with tools/build_catalog.py, then list it here.
// cover: id of the item shown on the start tile.
// pin: { itemId: cardNumber } — a photo every viewer meets as that card of the category
// (or as the next card, if they had already swiped past that number before it was pinned).
export const CATALOGS = [
  { id: 'rings', url: 'data/rings/catalog.json', cover: 'baf7bd5d' },
  { id: 'zaruchyny', url: 'data/zaruchyny/catalog.json', cover: '3b75299b', pin: { bb3448a1: 5 } }, // white gold with blue topaz
];

const str = (v, n) => String(v ?? '').slice(0, n);

function readCatalog(c, meta) {
  const items = (Array.isArray(c?.items) ? c.items : []).map((x) => ({
    id: str(x?.id, 12),
    src: PATH_RE.test(x?.src) ? x.src : '',
    pos: x?.pos === 0 || x?.pos === 1 ? x.pos : null, // half of a two-picture file (build --pack 2), or null for a file of its own
    hd: PATH_RE.test(x?.hd) ? x.hd : '', // bigger picture for the zoomed view, when the shop's photo had the detail
    label: str(x?.label, 90),
    store: str(x?.store, 40),
    url: /^https:\/\/[^\s"'<>]+$/.test(x?.url || '') ? x.url : '',
    tags: (Array.isArray(x?.tags) ? x.tags : []).slice(0, 16).map((t) => str(t, 30)),
  })).filter((x) => ID_RE.test(x.id) && x.src);
  const groups = c?.groups && typeof c.groups === 'object' ? c.groups : {};
  return {
    id: meta.id, name: str(c?.name, 40) || meta.id, items, byId: new Map(items.map((x) => [x.id, x])), builtin: true, cover: meta.cover,
    groups, order: Array.isArray(c?.order) ? c.order : [],
    pins: Object.entries(meta.pin || {}).map(([id, pos]) => ({ id, pos })).filter((p) => items.some((x) => x.id === p.id)).sort((a, b) => a.pos - b.pos),
    quiet: new Set(Array.isArray(c?.quiet) ? c.quiet : []),
  };
}

export async function loadCatalogs() {
  await Promise.all(CATALOGS.map(async (m) => {
    try {
      const r = await fetch(m.url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      app.BUILTIN.set(m.id, readCatalog(await r.json(), m));
    } catch (e) { console.warn('Каталог не завантажився:', m.id, e); }
  }));
}

export const catOf = (code) => code.split('.')[0];
export const groupOf = (deck, tag) => deck?.groups?.[tag] || 'Мітки';

export function decode(code) {
  if (typeof code !== 'string' || code[0] !== 'd') return null;
  const [dk, iid] = code.slice(1).split('.');
  const deck = findDeck(dk), p = deck?.byId?.get(iid) || deck?.items.find((x) => x.id === iid);
  return p ? { code, cat: 'd' + dk, photo: p, deck } : null;
}

export const titleOf = (it) => (it?.photo ? it.photo.label || 'Фото' : 'Варіант');

// Tags are never printed next to a photo: they are learned from and shown only in the results (taste profile).
// Prices are never shown or learned from: the choice is about looks only.

export function artOf(it) {
  if (!it?.photo) return '<div class="mono"><span>?</span></div>';
  const { src, label, pos } = it.photo;
  const alt = esc(label || 'Фото');
  // Catalog pictures built with --pack 2 come two to a file: a square window shows the left or the right half.
  if (src && it.deck?.builtin && pos != null) return `<span class="prw"><span class="prq"><img${pos ? ' class="r"' : ''} src="${esc(src)}" alt="${alt}" loading="lazy" draggable="false"></span></span>`;
  if (src) return `<img${it.deck?.builtin ? ' class="pr"' : ''} src="${esc(src)}" alt="${alt}" loading="lazy" draggable="false">`;
  return `<div class="mono"><span>${esc((label || '?')[0].toUpperCase())}</span><small>${esc(label || 'Фото лише на пристрої автора')}</small></div>`;
}
