// Darstellung: Hell, Dunkel oder Automatisch (wie das Gerät). Gilt pro Gerät.
import { h, store } from './ui.js';
import { icon } from './icons.js';

const media = window.matchMedia('(prefers-color-scheme: dark)');
export const getTheme = () => store('mzd_theme') || 'auto';

export function applyTheme(mode = getTheme()) {
  const dark = mode === 'dark' || (mode === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#0b1420' : '#154f90';
}
export function setTheme(mode) { store('mzd_theme', mode); applyTheme(mode); }
media.addEventListener && media.addEventListener('change', () => getTheme() === 'auto' && applyTheme());

const OPTIONS = [['light', 'sun', 'Hell'], ['dark', 'moon', 'Dunkel'], ['auto', 'monitor', 'Automatisch']];

// Auswahl mit drei Knöpfen (für Konto und Einstellungen)
export function themeControl() {
  const box = h('div', { class: 'view-toggle theme-toggle', role: 'group', 'aria-label': 'Darstellung' });
  const draw = () => {
    box.replaceChildren(...OPTIONS.map(([v, ic, label]) => h('button', { class: getTheme() === v ? 'on' : '', 'aria-pressed': getTheme() === v ? 'true' : 'false',
      onclick: () => { setTheme(v); draw(); } }, icon(ic, 16), ' ', label)));
  };
  draw();
  return box;
}

// Kleiner Umschalter (Seitenleiste im Admin-Bereich)
export function themeButton(cls = '') {
  const b = h('button', { class: 'theme-btn ' + cls, type: 'button' });
  const draw = () => {
    const cur = OPTIONS.find(o => o[0] === getTheme());
    b.replaceChildren(icon(cur[1], 16), ' ', cur[2]);
    b.title = 'Darstellung: ' + cur[2] + ' (klicken zum Wechseln)';
  };
  b.onclick = () => { const i = OPTIONS.findIndex(o => o[0] === getTheme()); setTheme(OPTIONS[(i + 1) % 3][0]); draw(); };
  draw();
  return b;
}
