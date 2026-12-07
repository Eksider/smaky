// Own category editor: name, photos from the gallery, captions and tags, sharing.
import { app, save, DEFAULT_CAT } from '../state.js';
import { esc, rid, now, clone, toast } from '../util.js';
import { IC } from './icons.js';
import { openSheet, closeSheet, confirmSheet, sheetHead } from './sheet.js';

async function toCanvas(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k));
    cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  } finally { URL.revokeObjectURL(url); }
}

// Uploaded to the artifact's asset store when allowed (others can then see it), else kept on this device.
async function addPhoto(file) {
  const A = app.cloud.assets;
  if (A) {
    try {
      const cv = await toCanvas(file, 1280);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
      const res = await A.upload(blob);
      if (res?.id) return '/_blob/' + res.id;
    } catch { /* fall back to a local copy */ }
  }
  return (await toCanvas(file, 900)).toDataURL('image/jpeg', 0.8);
}

export function openDeckEditor(deckId) {
  const src = deckId ? app.S.decks.find((d) => d.id === deckId) : null;
  const D = src ? clone(src) : { id: rid(8), name: '', items: [], shared: false, t: 0 };
  const C = app.cloud;
  const canShare = !!(C.db && C.uid && C.assets && C.canWrite !== false && !C.blocked && !C.pubBlocked);

  openSheet(`${sheetHead(src ? 'Змінити категорію' : 'Своя категорія')}
    <label class="f" for="de-name">Назва</label>
    <input type="text" id="de-name" maxlength="40" placeholder="Наприклад, сережки або сумки" value="${esc(D.name)}">
    <div class="row"><label class="btn filebtn">${IC.plus} Додати фото<input type="file" id="de-file" accept="image/*" multiple></label><span class="note" id="de-st" style="margin:0"></span></div>
    <p class="note">Підпис і мітки через кому (наприклад: срібло, мінімалізм) допомагають скласти профіль смаку.${C.assets ? '' : ' Фото зберігаються лише на цьому пристрої.'}</p>
    <div class="de-grid" id="de-grid"></div>
    ${canShare ? `<label class="tog"><input type="checkbox" id="de-share" ${D.shared ? 'checked' : ''}> Показати цю добірку всім, хто відкриває застосунок</label>` : ''}
    <div class="row" style="margin-top:18px">${src ? '<button class="btn warn" id="de-del">Видалити</button>' : ''}<span class="grow"></span><button class="btn ghost" data-close>Скасувати</button><button class="btn" id="de-save">Зберегти</button></div>`, (el) => {
    const grid = el.querySelector('#de-grid');
    const draw = () => {
      grid.innerHTML = D.items.length
        ? D.items.map((p, i) => `<div class="de-it" data-i="${i}"><div class="ph">${p.src ? `<img src="${esc(p.src)}" alt="">` : ''}<button class="x" data-rm="${i}" aria-label="Прибрати фото">${IC.x}</button>${p.src.startsWith('data:') ? '<span class="loc">на пристрої</span>' : ''}</div>` +
          `<input type="text" data-k="label" placeholder="Підпис" aria-label="Підпис" value="${esc(p.label)}" maxlength="60"><input type="text" data-k="tags" placeholder="Мітки через кому" aria-label="Мітки" value="${esc(p.tags.join(', '))}" maxlength="120"></div>`).join('')
        : '<p class="note">Ще немає фото. Додай кілька з галереї телефону.</p>';
    };
    draw();
    grid.addEventListener('input', (e) => {
      const box = e.target.closest('.de-it');
      if (!box) return;
      const p = D.items[+box.dataset.i];
      if (e.target.dataset.k === 'label') p.label = e.target.value.slice(0, 60);
      else p.tags = e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 8);
    });
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]');
      if (b) { D.items.splice(+b.dataset.rm, 1); draw(); }
    });
    el.querySelector('#de-file').addEventListener('change', async (e) => {
      const files = [...e.target.files].slice(0, 60), st = el.querySelector('#de-st');
      e.target.value = '';
      let k = 0, ok = 0;
      for (const f of files) {
        st.textContent = `Обробка ${++k} з ${files.length}…`;
        try { D.items.push({ id: rid(6), src: await addPhoto(f), label: '', tags: [] }); ok++; draw(); }
        catch { toast('Одне з фото не вдалося додати'); }
      }
      st.textContent = files.length ? `Додано: ${ok}` : '';
    });
    el.querySelector('#de-save').addEventListener('click', () => {
      D.name = el.querySelector('#de-name').value.trim().slice(0, 40) || 'Моя добірка';
      const sh = el.querySelector('#de-share');
      if (sh) D.shared = sh.checked;
      D.t = now();
      const i = app.S.decks.findIndex((d) => d.id === D.id);
      if (i >= 0) app.S.decks[i] = D; else app.S.decks.push(D);
      delete app.Q['d' + D.id];
      save();
      closeSheet();
      app.UI.cat = 'd' + D.id;
      app.hooks.go(D.items.length ? 'swipe' : 'cats');
      toast('Збережено');
    });
    el.querySelector('#de-del')?.addEventListener('click', () => confirmSheet(`Видалити «${D.name || 'добірку'}» разом з оцінками її фото?`, 'Видалити', () => {
      app.S.decks = app.S.decks.filter((d) => d.id !== D.id);
      for (const k of Object.keys(app.S.sw)) if (k.startsWith('d' + D.id + '.')) delete app.S.sw[k];
      delete app.Q['d' + D.id];
      app.HIST = app.HIST.filter((x) => x.cat !== 'd' + D.id);
      if (app.UI.cat === 'd' + D.id) app.UI.cat = DEFAULT_CAT;
      save();
      app.hooks.go('cats');
      toast('Видалено');
    }));
  });
}
