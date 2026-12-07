// The swipe deck: drag or buttons, undo, progress and a live taste panel on wide screens.
import { app, findDeck, save, DEFAULT_CAT } from '../state.js';
import { titleOf, artOf } from '../catalog.js';
import { stats, ensureQueue, againQueue, allCats } from '../engine.js';
import { $, esc, pl, now, reduceMotion, toast } from '../util.js';
import { miniHTML } from './parts.js';
import { openViewer } from './viewer.js';

let busy = false;
const STAMPS = '<span class="stamp like">Подобається</span><span class="stamp nope">Не моє</span><span class="stamp sup">Супер</span>';

function cardInner(it) {
  return `<div class="art">${artOf(it)}${it.match ? '<span class="match">Під твій смак</span>' : ''}</div>` +
    `<div class="cap"><h3>${esc(titleOf(it))}</h3></div>`; // no tags while choosing: they would steer the eye
}

export function renderChips() {
  const cats = allCats();
  if (!cats.some((c) => c.k === app.UI.cat)) app.UI.cat = cats[0]?.k || DEFAULT_CAT;
  const el = $('#sw-chips');
  el.innerHTML = cats.map((c) => `<button class="chip" data-chip="${esc(c.k)}" aria-pressed="${c.k === app.UI.cat}">${esc(c.title)}</button>`).join('');
  const on = el.querySelector('[aria-pressed=true]');
  if (on) el.scrollLeft = on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2;
}

export function renderSwipe() {
  renderChips();
  renderProg();
  renderDeck();
  renderSide();
}

function renderProg() {
  const cat = app.UI.cat, st = stats(cat), el = $('#sw-prog');
  const back = (app.Q[cat] || []).filter((x) => x.again).length;
  if (back) { el.innerHTML = `<span>Відхилені ще раз · залишилось ${back}. Свайп вправо поверне фото в колекцію</span>`; return; }
  const total = findDeck(cat.slice(1))?.items.filter((x) => x.src).length || 0, seen = Math.min(st.n, total), need = 10;
  const tail = st.n < need ? ` · ще ${pl(need - st.n, 'свайп', 'свайпи', 'свайпів')} до підбору` : ' · підбір під твій смак';
  el.innerHTML = `<span>${seen} з ${total} переглянуто${total ? tail : ''}</span><span class="bar"><i style="width:${total ? Math.round((seen / total) * 100) : 0}%"></i></span>`;
}

function emptyHTML(cat) {
  const d = findDeck(cat.slice(1));
  const own = d && app.S.decks.some((x) => x.id === d.id);
  if (!d) return `<div class="empty"><h3>Каталог не завантажився</h3><p class="note">Онови сторінку або обери іншу категорію.</p><button class="btn" data-tab="cats">До категорій</button></div>`;
  if (!d.items.some((x) => x.src)) {
    return `<div class="empty"><h3>У добірці ще немає фото</h3>${own ? `<button class="btn" data-edit="${esc(d.id)}">Додати фото</button>` : ''}</div>`;
  }
  return `<div class="empty"><h3>Усі фото переглянуто</h3><p class="note">Колекція і профіль смаку вже чекають.</p><div class="row center"><button class="btn" data-tab="coll">До колекції</button><button class="btn ghost" data-act="again">Переглянути відхилені ще раз</button></div></div>`;
}

export function renderDeck() {
  const deck = $('#deck'), cat = app.UI.cat, q = ensureQueue(cat);
  $('#undo').disabled = !app.HIST.length;
  for (const b of document.querySelectorAll('.act:not(.undo)')) b.disabled = !q.length;
  if (!q.length) { deck.innerHTML = emptyHTML(cat); return; }
  deck.innerHTML = (q[1] ? `<div class="card back" aria-hidden="true">${cardInner(q[1])}</div>` : '') +
    `<div class="card cur">${cardInner(q[0])}${STAMPS}</div>`;
  bindDrag(deck.querySelector('.card.cur'), q[0]);
}

export function renderSide() {
  const el = $('#sw-side');
  if (innerWidth < 900) { el.innerHTML = ''; return; }
  // Taste tags are kept for the results (Колекція): next to the photos they would steer the choice.
  const recent = stats(app.UI.cat).likes.slice().sort((a, b) => b.t - a.t).slice(0, 6);
  el.innerHTML = `<div class="panel"><h3>Твій смак</h3><p class="ptext">Обирай серцем: що саме тобі подобається, покаже розділ «Колекція».</p></div>` +
    (recent.length ? `<div class="panel"><h3>Останні вподобання</h3><div class="grid g3">${recent.map((x) => miniHTML(x.it, x.v === 2)).join('')}</div></div>` : '');
}

// v: 2 super-like, 1 like, -1 dislike.
export function commit(v) {
  const cat = app.UI.cat, q = app.Q[cat], it = q && q[0], card = $('#deck .card.cur');
  if (!it || !card || busy) return;
  busy = true;
  const rm = reduceMotion();
  card.style.animation = 'none';
  card.style.transition = rm ? 'opacity .15s' : 'transform .32s cubic-bezier(.45,.05,.8,.5), opacity .32s';
  if (!rm) card.style.transform = v === 2 ? 'translate(0,-120%) scale(.9)' : `translate(${v > 0 ? 130 : -130}%,4%) rotate(${v > 0 ? 16 : -16}deg)`;
  card.style.opacity = '0';
  const stamp = card.querySelector(v === 2 ? '.stamp.sup' : v > 0 ? '.stamp.like' : '.stamp.nope');
  if (stamp) stamp.style.opacity = 1;
  setTimeout(() => {
    app.HIST.push({ it, prev: app.S.sw[it.code] }); // prev: the old verdict of a photo shown again
    app.S.sw[it.code] = [v, now()];
    if (app.HIST.length > 40) app.HIST.shift();
    q.shift();
    busy = false;
    save();
    renderProg(); renderDeck(); renderSide();
  }, rm ? 150 : 300);
}

export function undo() {
  if (busy || !app.HIST.length) return;
  const { it, prev } = app.HIST.pop();
  if (prev) app.S.sw[it.code] = prev;
  else delete app.S.sw[it.code];
  app.UI.cat = it.cat;
  (app.Q[it.cat] || (app.Q[it.cat] = [])).unshift(it);
  save();
  renderSwipe();
}

// Show the disliked photos of this deck once more. Nothing is erased: a photo keeps its dislike
// unless it is swiped the other way now.
export function again() {
  const cat = app.UI.cat, q = againQueue(cat);
  if (!q.length) { toast('Відхилених фото немає'); return; }
  app.Q[cat] = q;
  renderSwipe();
}

function bindDrag(card, it) {
  let sx = 0, sy = 0, dx = 0, dy = 0, t0 = 0, on = false;
  const st = { like: card.querySelector('.stamp.like'), nope: card.querySelector('.stamp.nope'), sup: card.querySelector('.stamp.sup') };
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const paint = () => {
    st.like.style.opacity = clamp(dx / 90);
    st.nope.style.opacity = clamp(-dx / 90);
    st.sup.style.opacity = Math.abs(dx) < 60 ? clamp(-dy / 100) : 0;
  };
  card.addEventListener('pointerdown', (e) => {
    if (busy || e.button > 0) return;
    on = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; t0 = Date.now();
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none'; card.style.animation = 'none';
  });
  card.addEventListener('pointermove', (e) => {
    if (!on) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px,${dy}px) rotate(${dx / 18}deg)`;
    paint();
  });
  const end = () => {
    if (!on) return;
    on = false;
    const lim = Math.min(110, card.offsetWidth * 0.26);
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && Date.now() - t0 < 450) { // a tap, not a drag: look closer
      card.style.transform = '';
      paint();
      openViewer(it);
    } else if (dx > lim) commit(1);
    else if (dx < -lim) commit(-1);
    else if (dy < -110 && Math.abs(dx) < 90) commit(2);
    else { card.style.transition = 'transform .3s cubic-bezier(.2,.9,.3,1.25)'; card.style.transform = ''; dx = dy = 0; paint(); }
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}
