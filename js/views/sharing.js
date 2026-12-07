// Share screen: message with a code, opening someone's code, published tastes.
import { app, save } from '../state.js';
import { decode } from '../catalog.js';
import { shareText, unpack } from '../share.js';
import { $, esc, pl, rid, now, toast } from '../util.js';
import { IC } from './icons.js';
import { openSheet, sheetHead } from './sheet.js';
import { miniHTML } from './parts.js';

let rows = [], textTimer = null;

export function initShare() {
  const name = $('#sh-name');
  name.addEventListener('input', () => {
    app.S.name = name.value.slice(0, 40);
    save();
    clearTimeout(textTimer);
    textTimer = setTimeout(fillText, 400);
  });
  $('#sh-copy').addEventListener('click', async () => {
    const t = $('#sh-text');
    if (!t.value) { toast('Спершу посвайпай трохи'); return; }
    try { await navigator.clipboard.writeText(t.value); toast('Скопійовано. Встав у месенджер'); }
    catch { t.focus(); t.select(); toast('Текст виділено: скопіюй його вручну'); }
  });
  $('#sh-open').addEventListener('click', async () => {
    const box = $('#sh-in');
    try {
      const p = await unpack(box.value);
      const fr = { id: rid(8), name: p.n || 'Без імені', t: now(), p };
      const same = JSON.stringify(p);
      app.S.friends = [fr, ...app.S.friends.filter((x) => JSON.stringify(x.p) !== same)].slice(0, 20);
      save();
      box.value = '';
      renderFriends();
      openFriend(fr.p, fr.name);
    } catch (e) {
      toast(e.message === 'old' ? 'Цей браузер не відкриває стиснений код: онови його' : 'У тексті не знайдено коду смаків');
    }
  });
  $('#sh-friends').addEventListener('click', (e) => {
    const v = e.target.closest('[data-fr]'), d = e.target.closest('[data-frdel]');
    if (v) { const r = rows.find((x) => x.k === v.dataset.fr); if (r) openFriend(r.p, r.name); }
    if (d) { app.S.friends = app.S.friends.filter((f) => 'f:' + f.id !== d.dataset.frdel); save(); renderFriends(); }
  });
}

async function fillText() {
  $('#sh-text').value = (await shareText()) || 'Ще немає оцінок. Посвайпай трохи, і тут з’явиться повідомлення з результатами.';
}

function renderLive() {
  const el = $('#sh-live'), C = app.cloud;
  if (!C.db) {
    el.innerHTML = `<h3>Спільний доступ</h3><p class="note">${window.claude?.use && C.status === 'wait' ? 'Підключення…' : 'У цьому перегляді немає спільного сховища.'} Оцінки зберігаються на цьому пристрої, а поділитись ними можна повідомленням вище.</p>`;
    return;
  }
  if (!C.uid || C.canWrite === false || C.blocked || C.pubBlocked) {
    el.innerHTML = `<h3>Спільний доступ</h3><p class="note">Опубліковані смаки інших видно нижче, але твій рівень доступу не дозволяє публікувати свої. Власник застосунку може дати роль «Редактор» у меню «Поділитись» на claude.ai. Або надішли результати повідомленням.</p>`;
    return;
  }
  const when = C.pubAt ? new Date(C.pubAt).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }) : '';
  el.innerHTML = `<h3>Спільний доступ</h3><label class="tog"><input type="checkbox" id="sh-pub" ${app.S.pub ? 'checked' : ''}> Показувати мої смаки всім, хто відкриває цей застосунок</label>` +
    `<p class="note">${app.S.pub ? (when ? `Опубліковано, оновлено о ${when}.` : 'Публікується…') : 'Зараз твої смаки бачиш лише ти.'} Опубліковані смаки бачать усі, хто має доступ до застосунку, і вони оновлюються після свайпів.</p>`;
  el.querySelector('#sh-pub').addEventListener('change', (e) => { app.S.pub = e.target.checked; save(); renderLive(); });
}

export function renderFriends() {
  const box = $('#sh-friends');
  rows = [
    ...app.LIVE.taste.map((x) => ({ k: 'l:' + x.id, name: app.PN[x.id] || x.p.n || 'Без імені', p: x.p, live: true })),
    ...app.S.friends.map((f) => ({ k: 'f:' + f.id, name: f.name, p: f.p, live: false })),
  ];
  box.innerHTML = rows.length
    ? rows.map((r) => `<div class="fr"><span class="av">${esc((r.name[0] || '?').toUpperCase())}</span><div><b>${esc(r.name)}</b><small>${esc(Object.values(r.p.c).map((c) => c.t).join(', ') || 'Без оцінок')}${r.live ? ' · спільний доступ' : ' · з повідомлення'}</small></div><button class="btn ghost" data-fr="${esc(r.k)}">Переглянути</button>${r.live ? '' : `<button class="x" data-frdel="${esc(r.k)}" aria-label="Прибрати зі списку">${IC.x}</button>`}</div>`).join('')
    : `<p class="note">${app.LIVE.slow ? 'Спільні дані поки недоступні. ' : ''}Тут з’являться смаки, якими з тобою поділились.</p>`;
}

export function renderShare() {
  const name = $('#sh-name');
  if (document.activeElement !== name) name.value = app.S.name;
  fillText();
  renderLive();
  renderFriends();
}

// Someone's results: their profile text and liked items per category.
export function openFriend(p, name) {
  const decodeFor = (code) => {
    const known = decode(code); // built-in catalogs and decks this viewer has: the real photo
    if (known) return known;
    const ph = p.ph[code] || ['', ''];
    return { code, cat: code.split('.')[0], photo: { src: ph[0], label: ph[1], tags: [] } };
  };
  let h = sheetHead(`Смаки: ${esc(name)}`);
  const cats = Object.values(p.c);
  if (!cats.length) h += '<p class="note">Поки без оцінок.</p>';
  for (const c of cats) {
    const codes = [...c.s, ...c.l];
    h += `<div class="fsec"><h3>${esc(c.t)}</h3><p class="ptext">${esc(c.p || 'Профіль ще формується')}</p>` +
      `<p class="note" style="margin:0 0 12px">${pl(codes.length, 'вподобання', 'вподобання', 'вподобань')} з ${c.k} переглянутих</p>` +
      `<div class="grid">${codes.slice(0, 60).map((code) => miniHTML(decodeFor(code), c.s.includes(code), false)).join('')}</div></div>`;
  }
  openSheet(h);
}
