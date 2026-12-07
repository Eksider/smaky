// Small pieces shared by several screens.
import { esc } from '../util.js';
import { artOf, titleOf } from '../catalog.js';
import { IC } from './icons.js';

export function miniHTML(it, sup, clickable = true) {
  if (!it) return '';
  const inner = artOf(it) + (sup ? `<span class="st" title="Супер-лайк">${IC.star}</span>` : '');
  return clickable
    ? `<button class="mini" data-item="${esc(it.code)}" aria-label="${esc(titleOf(it))}">${inner}</button>`
    : `<div class="mini" role="img" aria-label="${esc(titleOf(it))}">${inner}</div>`;
}

// Like-rate rows per feature: "Рожеве золото ███░ 4 з 5".
export function barsHTML(pr, compact) {
  const groups = pr.bars.slice(0, compact ? 4 : 7);
  if (!groups.length) return '';
  return `<div class="bars">${groups.map((g) =>
    `<div class="battr">${esc(g.n)}</div>` +
    g.rows.slice(0, compact ? 1 : 2).map((r) =>
      `<div class="brow"><span>${esc(r.label)}</span><span class="bt"><i style="width:${Math.round(r.rate * 100)}%"></i></span><em>${r.l} з ${r.c}</em></div>`).join('')
  ).join('')}</div>`;
}
