// Ring size picker. Results cannot be sent without a size: whoever chooses a ring needs it.
import { app, save } from '../state.js';
import { SIZES, validSize, fmtSize } from '../util.js';
import { openSheet, closeSheet, sheetHead } from './sheet.js';

// done(size) runs inside the "Готово" tap, so it may still copy to the clipboard.
export function askSize(done, forSending = false) {
  let v = app.S.size;
  openSheet(`${sheetHead('Розмір каблучки')}
    <p>${forSending ? 'Без розміру результати не надіслати: хто обиратиме каблучку, має знати, яка підійде.' : 'Його побачать ті, кому ти надішлеш результати.'}</p>
    <div class="sizes" role="radiogroup" aria-label="Розмір каблучки">${SIZES.map((s) =>
      `<button class="sz" role="radio" aria-checked="${s === v}" data-sz="${s}">${fmtSize(s)}</button>`).join('')}</div>
    <details class="howto"><summary>Як дізнатись свій розмір</summary>
      <p class="note">Розмір — це внутрішній діаметр каблучки в міліметрах. Поклади на лінійку каблучку, яка добре сидить, і виміряй отвір. Або обгорни палець ниткою там, де носитимеш каблучку, виміряй довжину нитки й впиши її сюди:</p>
      <label class="f" for="sz-c">Обхват пальця, мм</label>
      <input type="number" id="sz-c" inputmode="decimal" min="35" max="90" step="0.5" placeholder="Наприклад, 54">
      <p class="note" id="sz-calc" aria-live="polite"></p>
    </details>
    <div class="row end"><button class="btn ghost" data-close>Скасувати</button><button class="btn" id="sz-ok"${v ? '' : ' disabled'}>${forSending ? 'Готово, скопіювати' : 'Готово'}</button></div>`, (el) => {
    const ok = el.querySelector('#sz-ok');
    const pick = (s) => {
      v = s;
      for (const b of el.querySelectorAll('.sz')) b.setAttribute('aria-checked', String(+b.dataset.sz === s));
      ok.disabled = !v;
    };
    el.querySelector('.sizes').addEventListener('click', (e) => {
      const b = e.target.closest('[data-sz]');
      if (b) pick(+b.dataset.sz);
    });
    // Circumference in mm -> diameter -> nearest half size.
    el.querySelector('#sz-c').addEventListener('input', (e) => {
      const c = parseFloat(String(e.target.value).replace(',', '.')), out = el.querySelector('#sz-calc');
      if (!(c > 0)) { out.textContent = ''; return; }
      const d = c / Math.PI, s = validSize(Math.round(d * 2) / 2);
      out.textContent = s ? `Діаметр ≈ ${fmtSize(Math.round(d * 10) / 10)} мм, тобто розмір ${fmtSize(s)}.` : 'Такий обхват поза звичайною шкалою розмірів (14–24): перевір вимір.';
      if (s) pick(s);
    });
    ok.addEventListener('click', () => {
      if (!v) return;
      app.S.size = v;
      save();
      closeSheet();
      done?.(v);
    });
  });
}
