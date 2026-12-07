// Start screen: pick a catalog, make your own from photos, or open a deck someone shared.
import { app } from '../state.js';
import { artOf } from '../catalog.js';
import { stats } from '../engine.js';
import { $, esc, pl } from '../util.js';
import { IC } from './icons.js';

const meta = (k, total) => {
  const st = stats(k), all = pl(total, 'фото', 'фото', 'фото');
  return st.n ? `${pl(st.likes.length, 'вподобання', 'вподобання', 'вподобань')} · ${st.n} з ${total} переглянуто` : `${all}, ще не переглянуто`;
};

const deckArt = (d) => {
  const liked = Object.entries(app.S.sw).filter(([c, v]) => v[0] > 0 && c.startsWith(`d${d.id}.`)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1])[0];
  const pid = liked ? liked[0].split('.')[1] : d.cover;
  const p = d.items.find((x) => x.id === pid && x.src) || d.items.find((x) => x.src);
  return p ? artOf({ code: '', photo: p, deck: d }) : `<div class="mono"><span>${esc((d.name[0] || '?').toUpperCase())}</span></div>`;
};

const tile = (k, art, title, sub, editId) =>
  `<div class="tw"><button class="tile" data-cat="${esc(k)}"><span class="ta">${art}</span><span class="tb"><b>${esc(title)}</b><small>${esc(sub)}</small></span></button>` +
  (editId ? `<button class="ed" data-edit="${esc(editId)}">Змінити</button>` : '') + '</div>';

export function renderCats() {
  const shown = (d) => d.items.filter((x) => x.src).length;
  let h = `<h2>Що обираємо сьогодні?</h2><p class="lead">Справжні фото з магазинів: вправо, якщо подобається, вліво, якщо ні. Застосунок запам’ятовує смак, підбирає схожі варіанти й збирає колекцію.</p><div class="tiles">`;
  for (const d of app.BUILTIN.values()) h += tile('d' + d.id, deckArt(d), d.name, meta('d' + d.id, shown(d)));
  for (const d of app.S.decks) h += tile('d' + d.id, deckArt(d), d.name, shown(d) ? meta('d' + d.id, shown(d)) : 'Додай фото', d.id);
  h += `<div class="tw"><button class="tile add" id="addDeck"><span class="ta">${IC.plus}</span><span class="tb"><b>Своя категорія</b><small>Квіти, одяг, будь-що: зі своїх фото</small></span></button></div></div>`;
  if (!app.BUILTIN.size) h += '<p class="note">Каталог фото не завантажився. Онови сторінку.</p>';
  const rem = [...app.REMOTE.values()];
  if (rem.length) {
    h += `<h3 class="sec">Добірки від інших</h3><div class="tiles">` +
      rem.map((d) => tile('d' + d.id, deckArt(d), d.name, `${app.PN[d.owner] || 'Інша людина'} · ${pl(shown(d), 'фото', 'фото', 'фото')}`)).join('') + '</div>';
  }
  $('#v-cats .pad').innerHTML = h;
}
