// Entry point: navigation, event wiring, boot.
import { app, loadLocal, save, DEFAULT_CAT } from './state.js';
import { loadCatalogs } from './catalog.js';
import { connect, queueRemote } from './cloud.js';
import { $ } from './util.js';
import { renderCats } from './views/cats.js';
import { renderSwipe, renderChips, renderSide, commit, undo, again } from './views/swipe.js';
import { renderColl, openItem, resetCat } from './views/collection.js';
import { initShare, renderShare } from './views/sharing.js';
import { openDeckEditor } from './views/editor.js';
import { closeSheet, sheetOpen } from './views/sheet.js';

const VIEWS = { cats: renderCats, swipe: renderSwipe, coll: renderColl, share: renderShare };

function go(tab) {
  if (!VIEWS[tab]) tab = 'cats';
  app.UI.tab = tab;
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === 'v-' + tab);
  for (const b of document.querySelectorAll('#nav [data-tab]')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  VIEWS[tab]();
  $('#main').scrollTop = 0;
}

function setCat(k) {
  app.UI.cat = k;
  if (app.S.cat !== k) { app.S.cat = k; save(); }
}

app.hooks.go = go;
app.hooks.onSave = queueRemote;
app.hooks.refreshAll = () => VIEWS[app.UI.tab]();
// Background updates must not rebuild a card that is being dragged.
app.hooks.refreshSoft = () => {
  const t = app.UI.tab;
  if (t === 'swipe') { renderChips(); renderSide(); }
  else if (t === 'share') renderShare();
  else if (!sheetOpen()) VIEWS[t]();
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-cat],[data-chip],[data-co],[data-item],[data-edit],[data-act],#addDeck');
  if (!t || t.closest('#sh-friends')) return;
  const d = t.dataset;
  if (d.tab) { closeSheet(); go(d.tab); }
  else if (d.cat) { setCat(d.cat); go('swipe'); }
  else if (d.chip) { setCat(d.chip); renderSwipe(); }
  else if (d.co) { app.UI.coCat = d.co; renderColl(); }
  else if (d.item) openItem(d.item);
  else if (d.edit) openDeckEditor(d.edit);
  else if (t.id === 'addDeck') openDeckEditor(null);
  else if (d.act === 'like') commit(1);
  else if (d.act === 'nope') commit(-1);
  else if (d.act === 'sup') commit(2);
  else if (d.act === 'undo') undo();
  else if (d.act === 'again') again();
  else if (d.act === 'reset') resetCat();
  else if (d.act === 'go-swipe') { setCat(app.UI.coCat); go('swipe'); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheetOpen()) { closeSheet(); return; }
  if (app.UI.tab !== 'swipe' || sheetOpen() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const k = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 2 }[e.key];
  if (k) { e.preventDefault(); commit(k); }
  else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key === 'z')) { e.preventDefault(); undo(); }
});

let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (app.UI.tab === 'swipe') renderSide(); }, 200); });

async function boot(hot) {
  const [st] = await Promise.all([loadLocal(), loadCatalogs()]);
  if (st) app.S = st;
  app.UI.cat = app.S.cat || DEFAULT_CAT;
  let tab = Object.keys(app.S.sw).length ? 'swipe' : 'cats';
  if (hot && typeof hot === 'object') {
    if (VIEWS[hot.tab]) tab = hot.tab;
    if (typeof hot.cat === 'string') app.UI.cat = hot.cat;
    if (typeof hot.coCat === 'string') app.UI.coCat = hot.coCat;
  }
  initShare();
  go(tab);
  window.claude?.hot?.snapshot?.(() => ({ tab: app.UI.tab, cat: app.UI.cat, coCat: app.UI.coCat }));
  connect();
}

const start = (d) => boot(d || {}).catch((err) => { console.error(err); go('cats'); });
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
