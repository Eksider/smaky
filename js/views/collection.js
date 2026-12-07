// Collection: taste profile with the "ideal" item, liked grid, rejected list, reset.
import { app, save } from '../state.js';
import { decode, titleOf, artOf, catOf } from '../catalog.js';
import { stats, profile, allCats, catTitle } from '../engine.js';
import { $, esc, pl, now, toast } from '../util.js';
import { openSheet, closeSheet, confirmSheet, sheetHead } from './sheet.js';
import { miniHTML, barsHTML } from './parts.js';
import { openViewer } from './viewer.js';
import { unsaved } from '../backup.js';

export function renderColl() {
  const root = $('#v-coll .pad');
  const cats = allCats().filter((c) => stats(c.k).n);
  if (!cats.length) {
    root.innerHTML = `<h2>Моя колекція</h2><div class="panel"><p>Тут збиратимуться вподобані варіанти й профіль смаку.</p><button class="btn" data-tab="cats">Обрати категорію</button></div>`;
    return;
  }
  if (!cats.some((c) => c.k === app.UI.coCat)) app.UI.coCat = cats.some((c) => c.k === app.UI.cat) ? app.UI.cat : cats[0].k;
  const pr = profile(app.UI.coCat), st = pr.st, risk = unsaved();
  // Ratings live only in this browser: a gentle reminder once a fair number is not in a backup file.
  const nudge = risk >= 30 ? `<div class="nudge"><p>Без копії: ${pl(risk, 'оцінка', 'оцінки', 'оцінок')}. Оцінки живуть лише в цьому браузері: збережи копію, щоб не втратити їх.</p><button class="btn ghost" data-tab="share" data-to="backup">Зберегти копію</button></div>` : '';
  root.innerHTML = `<h2>Моя колекція</h2>${nudge}
    <div class="chips" role="toolbar" aria-label="Категорії">${cats.map((c) => `<button class="chip" data-co="${esc(c.k)}" aria-pressed="${c.k === app.UI.coCat}">${esc(c.title)}<b>${stats(c.k).likes.length}</b></button>`).join('')}</div>
    <div class="prof">
      <div class="ideal">${pr.ideal ? `<button class="mini" data-item="${esc(pr.ideal.code)}" aria-label="${esc(titleOf(pr.ideal))}">${artOf(pr.ideal)}</button>` : '<div class="mono"><span>?</span></div>'}<span>Найулюбленіше</span></div>
      <div><h3>Профіль смаку</h3><p class="ptext">${esc(pr.text || 'Ще формується: постав кілька лайків')}</p>${barsHTML(pr)}${pr.bad.length ? `<p class="note">Не до вподоби: ${esc(pr.bad.join(', '))}</p>` : ''}
        ${pr.next ? `<div class="sugg">${miniHTML(pr.next, false)}<div><b>Ще не переглянуто, але схоже на твій смак</b><small>${esc(titleOf(pr.next))}</small></div></div>` : ''}</div>
    </div>
    <div class="ghead"><h3>${pl(st.likes.length, 'вподобання', 'вподобання', 'вподобань')}</h3><span class="note">${st.n} переглянуто</span></div>
    <div class="grid">${st.likes.map((x) => miniHTML(x.it, x.v === 2)).join('') || '<p class="note">Поки жодного лайка в цій категорії.</p>'}</div>
    <details class="rej"><summary>Не сподобались (${st.n - st.likes.length})</summary><div class="grid" id="co-rej"></div></details>
    <div class="row" style="margin-top:22px"><button class="btn ghost" data-act="go-swipe">Свайпати далі</button><button class="btn warn" data-act="reset">Почати категорію спочатку</button></div>`;
  root.querySelector('details.rej').addEventListener('toggle', (e) => {
    if (!e.target.open) return;
    const rej = Object.entries(app.S.sw).filter(([c, v]) => v[0] < 0 && catOf(c) === app.UI.coCat).sort((a, b) => b[1][1] - a[1][1]).slice(0, 120);
    $('#co-rej').innerHTML = rej.map(([c]) => miniHTML(decode(c), false)).join('');
  });
}

export function openItem(code) {
  const it = decode(code);
  if (!it) return;
  const v = app.S.sw[code]?.[0];
  const btns = v > 0
    ? `<button class="btn ghost" data-v="-1">Прибрати з колекції</button><button class="btn" data-v="${v === 2 ? 1 : 2}">${v === 2 ? 'Зробити звичайним лайком' : 'Супер-лайк'}</button>`
    : `<button class="btn" data-v="1">Повернути в колекцію</button>`;
  const p = it.photo, shop = p.url ? `<a class="btn ghost" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">У магазині${p.store ? ' ' + esc(p.store) : ''} ↗</a>` : '';
  openSheet(`${sheetHead(esc(titleOf(it)))}<button class="big" aria-label="Збільшити фото">${artOf(it)}</button><div class="row">${btns}${shop}</div>`, (el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('.big')) { openViewer(it); return; }
      const b = e.target.closest('[data-v]');
      if (!b) return;
      app.S.sw[code] = [+b.dataset.v, now()];
      save();
      closeSheet();
      renderColl();
      toast('Оновлено');
    });
  });
}

export function resetCat() {
  const cat = app.UI.coCat;
  confirmSheet(`Усі оцінки в категорії «${catTitle(cat)}» буде стерто, і підбір почнеться з нуля.`, 'Стерти оцінки', () => {
    for (const k of Object.keys(app.S.sw)) if (catOf(k) === cat) delete app.S.sw[k];
    delete app.Q[cat];
    app.HIST = app.HIST.filter((x) => x.it.cat !== cat);
    save();
    renderColl();
    toast('Категорію почато спочатку');
  });
}
