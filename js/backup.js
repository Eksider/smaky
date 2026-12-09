// Keeping ratings safe: they live only in this browser, so the app asks it not to clear them
// and can save everything (likes, dislikes, own decks, opened results) to a file and read it back.
import { app, save, sanitize } from './state.js';
import { now, toast } from './util.js';

const KIND = 'smaky-backup';

export const ratingCount = () => Object.keys(app.S.sw).length;

// Ratings made since the last backup file (all of them if there was none).
export const unsaved = () => Math.max(0, ratingCount() - (app.S.bk?.n || 0));

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Browsers may clear site data when space runs low (Safari: after 7 days without a visit, unless the
// site is on the home screen). A persistent-storage grant asks them not to. Asked once, after a swipe.
let asked = false;
export async function askPersist() {
  if (asked) return;
  asked = true;
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* not offered */ }
}

export async function persisted() {
  try { return !!(await navigator.storage?.persisted?.()); } catch { return false; }
}

function fileName() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `smaky-kopiia-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.json`;
}

// Phones get the share sheet (save to Files, send to yourself in a messenger), computers a download.
export async function saveBackup() {
  const n = ratingCount();
  if (!n && !app.S.decks.length) { toast('Ще немає чого зберігати: посвайпай трохи'); return false; }
  const body = JSON.stringify({ kind: KIND, v: 1, t: now(), state: app.S });
  const file = new File([body], fileName(), { type: 'application/json' });
  const phone = matchMedia('(pointer: coarse)').matches;
  try {
    if (phone && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Смаки: копія оцінок' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  } catch (e) {
    if (e?.name !== 'AbortError') toast('Не вдалося зберегти файл');
    return false;
  }
  app.S.bk = { t: now(), n };
  save();
  toast('Копію збережено. Тримай файл там, де не загубиться');
  return true;
}

// Merge a backup into what is here: for each photo the newer verdict wins, nothing is deleted.
// Returns how many ratings were new here, or -1 when the file is not a backup.
export async function restoreBackup(file) {
  let o;
  try { o = JSON.parse(await file.text()); } catch { o = null; }
  const r = sanitize(o?.kind === KIND ? o.state : o);
  if (!r || (!Object.keys(r.sw).length && !r.decks.length)) { toast('Це не файл копії «Смаків»'); return -1; }
  const S = app.S;
  let added = 0;
  for (const [code, v] of Object.entries(r.sw)) {
    const mine = S.sw[code];
    if (!mine) added++;
    if (!mine || v[1] > mine[1]) S.sw[code] = v;
  }
  for (const d of r.decks) {
    const i = S.decks.findIndex((x) => x.id === d.id);
    if (i < 0) S.decks.push(d);
    else if (d.t > S.decks[i].t) S.decks[i] = d;
  }
  const known = new Set(S.friends.map((f) => JSON.stringify(f.p)));
  S.friends = [...S.friends, ...r.friends.filter((f) => !known.has(JSON.stringify(f.p)))].slice(0, 20);
  if (!S.name) S.name = r.name;
  if (!S.size) S.size = r.size;
  S.bk = { t: now(), n: Math.max(S.bk?.n || 0, Object.keys(r.sw).length) }; // that file holds this many
  app.Q = {};
  app.HIST = [];
  save();
  return added;
}
