// Entry point: navigation, event wiring, opening a results link, boot.
import { app, loadLocal, save, DEFAULT_CAT } from './state.js';
import { loadCatalogs } from './catalog.js';
import { linkCode } from './share.js';
import { askPersist, unsaved } from './backup.js';
import { $ } from './util.js';
import { renderCats } from './views/cats.js';
import { renderSwipe, renderChips, renderSide, commit, undo, again } from './views/swipe.js';
import { renderColl, openItem, resetCat } from './views/collection.js';
import { initShare, renderShare, openCode } from './views/sharing.js';
import { openDeckEditor } from './views/editor.js';
import { closeSheet, sheetOpen } from './views/sheet.js';
import { closeViewer, viewerOpen } from './views/viewer.js';

const VIEWS = { cats: renderCats, swipe: renderSwipe, coll: renderColl, share: renderShare };

function go(tab, to) {
  if (!VIEWS[tab]) tab = 'cats';
  app.UI.tab = tab;
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === 'v-' + tab);
  for (const b of document.querySelectorAll('#nav [data-tab]')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  VIEWS[tab]();
  const el = to && document.getElementById('sh-' + to);
  if (el) el.scrollIntoView({ block: 'start' });
  else $('#main').scrollTop = 0;
  renderStore();
}

function setCat(k) {
  app.UI.cat = k;
  if (app.S.cat !== k) { app.S.cat = k; save(); }
}

// Header badge: where the ratings are kept, and whether a backup is due.
function renderStore() {
  const el = $('#store'), risk = unsaved();
  const off = app.storeMode === 'mem';
  el.className = 'store' + (off ? ' off' : risk >= 30 ? ' due' : '');
  el.querySelector('span').textContent = off ? 'Без збереження' : risk >= 30 ? 'Зберегти копію' : 'На пристрої';
  el.title = off ? 'Браузер не дає зберігати дані: оцінки зникнуть після закриття сторінки'
    : 'Оцінки зберігаються в цьому браузері. Натисни, щоб зберегти копію';
}

app.hooks.go = go;
app.hooks.onSave = () => { askPersist(); renderStore(); };
app.hooks.refreshAll = () => VIEWS[app.UI.tab]();

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-cat],[data-chip],[data-co],[data-item],[data-edit],[data-act],#addDeck');
  if (!t || t.closest('#sh-friends')) return;
  const d = t.dataset;
  if (d.tab) { closeSheet(); go(d.tab, d.to); }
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
  if (e.key === 'Escape' && viewerOpen()) { closeViewer(); return; }
  if (e.key === 'Escape' && sheetOpen()) { closeSheet(); return; }
  if (app.UI.tab !== 'swipe' || sheetOpen() || viewerOpen() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const k = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 2 }[e.key];
  if (k) { e.preventDefault(); commit(k); }
  else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key === 'z')) { e.preventDefault(); undo(); }
});

let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (app.UI.tab === 'swipe') renderSide(); }, 200); });

// A link with someone's results (…#r=SMK1…): open them, then tidy the address so a reload does not repeat it.
async function openLink() {
  const code = linkCode();
  if (!code) return false;
  history.replaceState(null, '', location.pathname + location.search);
  closeViewer();
  go('share');
  await openCode(code);
  return true;
}
addEventListener('hashchange', openLink);

async function boot() {
  const [st] = await Promise.all([loadLocal(), loadCatalogs()]);
  if (st) app.S = st;
  app.UI.cat = app.S.cat || DEFAULT_CAT;
  initShare();
  if (await openLink()) return;
  go(Object.keys(app.S.sw).length ? 'swipe' : 'cats');
}

boot().catch((err) => { console.error(err); go('cats'); });
