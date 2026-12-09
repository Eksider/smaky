// Share screen: message with a link to the results, opening someone's results, backup of the ratings.
import { app, save } from '../state.js';
import { decode } from '../catalog.js';
import { shareText, unpack } from '../share.js';
import { saveBackup, restoreBackup, ratingCount, unsaved, persisted, isInstalled, isIOS } from '../backup.js';
import { $, esc, pl, rid, now, toast, fmtSize } from '../util.js';
import { IC } from './icons.js';
import { openSheet, sheetHead } from './sheet.js';
import { miniHTML } from './parts.js';
import { askSize } from './size.js';

let rows = [], textTimer = null;

export function initShare() {
  const name = $('#sh-name');
  name.addEventListener('input', () => {
    app.S.name = name.value.slice(0, 40);
    save();
    clearTimeout(textTimer);
    textTimer = setTimeout(fillText, 400);
  });
  $('#sh-copy').addEventListener('click', () => {
    if (!Object.keys(app.S.sw).length) { toast('Спершу посвайпай трохи'); return; }
    if (!app.S.size) { askSize(() => { renderSize(); copyMessage(); }, true); return; } // no size, no sending
    copyMessage();
  });
  $('#sh-size').addEventListener('click', () => askSize(renderSize));
  $('#sh-open').addEventListener('click', async () => {
    const box = $('#sh-in');
    if (await openCode(box.value)) box.value = '';
  });
  $('#sh-backup').addEventListener('click', async (e) => {
    if (e.target.closest('#bk-save') && await saveBackup()) renderBackup();
  });
  $('#sh-backup').addEventListener('change', async (e) => {
    const f = e.target.closest('#bk-file')?.files?.[0];
    if (!f) return;
    e.target.value = '';
    const added = await restoreBackup(f);
    if (added < 0) return;
    toast(added ? `Відновлено: ${pl(added, 'нова оцінка', 'нові оцінки', 'нових оцінок')}` : 'Усі оцінки з копії вже були тут');
    app.hooks.refreshAll?.();
  });
  $('#sh-friends').addEventListener('click', (e) => {
    const v = e.target.closest('[data-fr]'), d = e.target.closest('[data-frdel]');
    if (v) { const r = rows.find((x) => x.k === v.dataset.fr); if (r) openFriend(r.p, r.name); }
    if (d) { app.S.friends = app.S.friends.filter((f) => 'f:' + f.id !== d.dataset.frdel); save(); renderFriends(); }
  });
}

// Results from a pasted message or an opened link: kept in the list and shown at once.
export async function openCode(text) {
  try {
    const p = await unpack(text);
    const fr = { id: rid(8), name: p.n || 'Без імені', t: now(), p };
    const same = JSON.stringify(p);
    app.S.friends = [fr, ...app.S.friends.filter((x) => JSON.stringify(x.p) !== same)].slice(0, 20);
    save();
    renderFriends();
    openFriend(fr.p, fr.name);
    return true;
  } catch (e) {
    toast({ old: 'Цей браузер не відкриває стиснений код: онови його', net: 'Не вдалося завантажити результати: перевір інтернет', gone: 'За цим посиланням результатів немає' }[e.message] || 'У тексті не знайдено коду смаків');
    return false;
  }
}

// The message, ready only when there are ratings and a ring size.
async function fillText() {
  const t = await shareText();
  $('#sh-text').value = !t ? 'Ще немає оцінок. Посвайпай трохи, і тут з’явиться повідомлення з результатами.'
    : !app.S.size ? 'Вкажи розмір каблучки: без нього результати не надіслати.'
    : t;
}

// Called straight from a tap. The text is built asynchronously, so it goes to the clipboard as a
// promise (ClipboardItem): Safari copies only inside the tap itself.
async function copyMessage() {
  const textP = shareText(true);
  textP.then(fillText, () => {}); // the box then shows the short link that was just made
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': textP.then((t) => new Blob([t], { type: 'text/plain' })) })]);
    } else await navigator.clipboard.writeText(await textP);
    toast('Скопійовано. Встав у месенджер');
  } catch {
    const t = $('#sh-text');
    t.value = await textP;
    t.focus(); t.select();
    toast('Текст виділено: скопіюй його вручну');
  }
}

function renderSize() {
  $('#sh-size-v').textContent = app.S.size ? fmtSize(app.S.size) : 'не вказано';
  $('#sh-sizebox').classList.toggle('need', !app.S.size);
  $('#sh-size').textContent = app.S.size ? 'Змінити' : 'Вказати';
  fillText();
}

// Ratings live only in this browser: a backup file, and how to keep the browser from clearing them.
async function renderBackup() {
  const el = $('#sh-backup'), n = ratingCount(), risk = unsaved(), bk = app.S.bk;
  const when = bk?.t ? new Date(bk.t * 1000).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' }) : '';
  const state = !n ? 'Оцінок ще немає.'
    : !bk ? `${pl(n, 'оцінка', 'оцінки', 'оцінок')}, копії ще не було.`
    : risk ? `Остання копія: ${when}. Відтоді нових оцінок: ${risk}.`
    : `Остання копія: ${when}, у ній усі оцінки.`;
  const tip = isInstalled() ? ''
    : isIOS() ? '<p class="note">Додай «Смаки» на початковий екран (Safari → кнопка «Поділитися» → «На початковий екран»): тоді iPhone не стиратиме оцінки, навіть якщо довго не відкривати застосунок.</p>'
    : '<p class="note">Додай «Смаки» на головний екран (меню браузера → «Додати на головний екран» або «Установити застосунок»): так оцінки зберігаються надійніше і застосунок відкривається одним дотиком.</p>';
  el.innerHTML = `<h3>Копія оцінок</h3><p class="ptext small">${esc(state)}</p>` +
    `<p class="note">Оцінки зберігаються лише в цьому браузері. Копія: файл з усіма лайками, дизлайками і своїми добірками. Збережи його у «Файли» або надішли собі в месенджер, а на новому телефоні відкрий через «Відновити з копії».</p>` +
    `<div class="row"><button class="btn" id="bk-save">Зберегти копію</button><label class="btn ghost filebtn">Відновити з копії<input type="file" id="bk-file" accept=".json,application/json"></label></div>` +
    tip + ((await persisted()) ? '<p class="note">Браузер пообіцяв не стирати дані цього сайту.</p>' : '');
}

export function renderFriends() {
  const box = $('#sh-friends');
  rows = app.S.friends.map((f) => ({ k: 'f:' + f.id, name: f.name, p: f.p }));
  box.innerHTML = rows.length
    ? rows.map((r) => `<div class="fr"><span class="av">${esc((r.name[0] || '?').toUpperCase())}</span><div><b>${esc(r.name)}</b><small>${r.p.z ? `розмір ${esc(fmtSize(r.p.z))} · ` : ''}${esc(Object.values(r.p.c).map((c) => c.t).join(', ') || 'Без оцінок')}</small></div><button class="btn ghost" data-fr="${esc(r.k)}">Переглянути</button><button class="x" data-frdel="${esc(r.k)}" aria-label="Прибрати зі списку">${IC.x}</button></div>`).join('')
    : '<p class="note">Тут з’являться смаки, якими з тобою поділились.</p>';
}

export function renderShare() {
  const name = $('#sh-name');
  if (document.activeElement !== name) name.value = app.S.name;
  renderSize();
  renderBackup();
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
  if (p.z) h += `<p class="fsize">Розмір каблучки: <b>${esc(fmtSize(p.z))}</b></p>`;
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
