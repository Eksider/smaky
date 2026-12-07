// Bottom sheet (a centred dialog on wide screens) used for details, editors and confirmations.
import { $, esc } from '../util.js';
import { IC } from './icons.js';

let lastFocus = null;

export const sheetHead = (title) => `<div class="shh"><h3>${title}</h3><button class="x" data-close aria-label="Закрити">${IC.x}</button></div>`;

export function openSheet(html, mount) {
  const sh = $('#sheet');
  lastFocus = document.activeElement;
  sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true">${html}</div>`;
  sh.hidden = false;
  sh.onclick = (e) => { if (e.target === sh || e.target.closest('[data-close]')) closeSheet(); };
  if (mount) mount(sh.firstElementChild);
  sh.querySelector('.x')?.focus({ preventScroll: true });
}

export function closeSheet() {
  const sh = $('#sheet');
  if (sh.hidden) return;
  sh.hidden = true;
  sh.innerHTML = '';
  lastFocus?.focus?.({ preventScroll: true });
}

export const sheetOpen = () => !$('#sheet').hidden;

export function confirmSheet(text, okLabel, fn) {
  openSheet(`${sheetHead('Точно?')}<p>${esc(text)}</p><div class="row end"><button class="btn ghost" data-close>Скасувати</button><button class="btn warn" id="cf-ok">${esc(okLabel)}</button></div>`, (el) => {
    el.querySelector('#cf-ok').onclick = () => { closeSheet(); fn(); };
  });
}
