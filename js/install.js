// «Als App speichern»: Anleitung für iPhone/iPad und Android
import { h, fill, mount, brand, store, toast, pageSize } from './ui.js';
import { icon } from './icons.js';

let deferredPrompt = null;   // Android/Chrome: direkter Installations-Dialog
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
window.addEventListener('appinstalled', () => { deferredPrompt = null; store('mzd_installed', '1'); });

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
export function platform() {
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'apple';
  if (/Android/.test(ua)) return 'android';
  return 'other';
}
const isSamsung = () => /SamsungBrowser/.test(navigator.userAgent || '');
const isIosNotSafari = () => platform() === 'apple' && /CriOS|FxiOS|EdgiOS|GSA|Instagram|FBAN|FBAV/.test(navigator.userAgent || '');

// Symbole, wie sie im Browser aussehen
const ICON = { safari: 'compass', share: 'share', addsq: 'squarePlus', dots3v: 'dotsV', install: 'download', menu: 'menu', chrome: 'globe', check: 'check' };
const ico = name => h('span', { class: 'step-ico' }, icon(ICON[name] || name, 22));

function steps(list) {
  return h('ol', { class: 'steps' }, list.map(([icon, title, text], i) => h('li', {},
    h('span', { class: 'step-num' }, i + 1),
    icon ? ico(icon) : h('span', { class: 'step-ico empty' }),
    h('div', {}, h('b', {}, title), text ? h('div', { class: 'small muted' }, text) : null))));
}

export function guideApple() {
  return h('div', { class: 'guide' },
    h('h3', {}, icon('app', 20), ' iPhone und iPad'),
    steps([
      ['safari', 'Link in Safari öffnen', 'mzd-binningen.github.io/mahlzeitendienst – bitte in Safari, nicht in WhatsApp oder einer anderen App.'],
      ['share', 'Auf «Teilen» tippen', 'Das Viereck mit dem Pfeil nach oben, unten in der Mitte (iPad: oben rechts). Siehst du es nicht, zuerst auf die drei Punkte ⋯ tippen.'],
      ['addsq', '«Zum Home-Bildschirm» wählen', 'Dafür in der Liste etwas nach unten wischen.'],
      ['check', 'Oben rechts auf «Hinzufügen» tippen', 'Jetzt ist das blau-grüne Symbol «MZD Plan» auf deinem Home-Bildschirm.'],
    ]));
}
export function guideAndroid() {
  return h('div', { class: 'guide' },
    h('h3', {}, icon('app', 20), ' Android (z. B. Samsung)'),
    steps([
      ['chrome', 'Link in Chrome öffnen', 'mzd-binningen.github.io/mahlzeitendienst'],
      ['dots3v', 'Oben rechts auf die drei Punkte ⋮ tippen', 'Im Samsung-Browser: unten rechts auf die drei Striche.'],
      ['install', '«App installieren» oder «Zum Startbildschirm hinzufügen»', 'Samsung-Browser: «Seite hinzufügen zu» → «Startbildschirm».'],
      ['check', 'Mit «Installieren» bzw. «Hinzufügen» bestätigen', 'Das Symbol «MZD Einsatzplan» erscheint auf dem Startbildschirm.'],
    ]));
}

// Ganze Seite: #/app
export function viewInstall() {
  pageSize('portrait');
  const p = platform();
  const tabs = h('div', { class: 'view-toggle' });
  const content = h('div');
  let cur = p === 'android' ? 'android' : 'apple';
  const draw = () => {
    fill(tabs,
      h('button', { class: cur === 'apple' ? 'on' : '', onclick: () => { cur = 'apple'; draw(); } }, 'iPhone / iPad'),
      h('button', { class: cur === 'android' ? 'on' : '', onclick: () => { cur = 'android'; draw(); } }, 'Android'));
    fill(content, cur === 'apple' ? guideApple() : guideAndroid());
  };
  draw();
  const direct = deferredPrompt ? h('div', { class: 'card hero' },
    h('h2', {}, 'Mit einem Tipp installieren'),
    h('p', { class: 'muted' }, 'Dein Handy kann den Einsatzplan direkt als App speichern.'),
    h('button', { class: 'btn on-dark', onclick: installNow }, icon('download', 18), 'Jetzt installieren')) : null;
  mount(h('div', { class: 'd-shell guide-page' },
    h('div', { class: 'd-top no-print' }, brand('', '#/'), h('a', { class: 'btn ghost sm', href: history.length > 1 ? 'javascript:history.back()' : '#/' }, '‹ Zurück')),
    h('div', { class: 'print-only' }, brand('lg')),
    h('h1', { class: 'd-hello' }, 'Den Einsatzplan als App speichern'),
    h('div', { class: 'app-intro' },
      h('div', { class: 'app-icon-demo' }, h('img', { src: 'img/icon-180.png', alt: 'App-Symbol' }), h('span', {}, 'MZD Plan')),
      h('p', {}, 'So hast du den Einsatzplan mit einem Tipp auf dem Home-Bildschirm – wie eine richtige App, mit diesem blau-grünen Symbol.'),
      h('div', { class: 'print-only qr-box' }, h('img', { src: 'img/qr.png', alt: 'QR-Code' }), h('span', { class: 'small' }, 'Mit der Handy-Kamera scannen'))),
    isStandalone() ? h('div', { class: 'banner live' }, icon('checkCircle', 18), ' Du benutzt den Einsatzplan bereits als App. Alles erledigt!') : null,
    isIosNotSafari() ? h('div', { class: 'banner warn' }, 'Hinweis: Du bist gerade nicht in Safari. Bitte den Link kopieren und in Safari öffnen.') : null,
    direct,
    h('div', { class: 'row no-print', style: { marginBottom: '.8rem' } }, tabs),
    h('div', { class: 'card no-print' }, content),
    h('div', { class: 'print-only print-both' }, h('div', { class: 'card' }, guideApple()), h('div', { class: 'card' }, guideAndroid())),
    h('div', { class: 'card ok' },
      h('h3', {}, 'Gut zu wissen'),
      h('ul', { class: 'tips' },
        h('li', {}, 'Beim ersten Öffnen der App nochmals auf deinen Namen tippen und den PIN eingeben. Danach bleibst du angemeldet.'),
        h('li', {}, 'Die App braucht keinen App Store und keinen Speicherplatz. Sie zeigt immer den neuesten Plan.'),
        h('li', {}, 'Fragen? Tim Wehrli, 076 366 01 61'))),
    h('div', { class: 'row no-print' },
      h('button', { class: 'btn light', onclick: () => window.print() }, icon('printer', 18), 'Anleitung drucken'),
      h('a', { class: 'btn', href: '#/' }, 'Zum Einsatzplan'))));
}

export async function installNow() {
  if (!deferredPrompt) { location.hash = '#/app'; return; }
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  if (outcome === 'accepted') toast('Super – der Einsatzplan ist jetzt auf deinem Startbildschirm');
}

// Kleiner Hinweis auf der Startseite (bis er weggeklickt wird)
export function installHint() {
  if (isStandalone() || store('mzd_hint_hidden') === '1' || platform() === 'other') return null;
  const card = h('div', { class: 'card install-hint' },
    h('div', { class: 'row', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
      h('img', { src: 'img/icon-180.png', alt: '', class: 'hint-icon' }),
      h('div', { class: 'grow' },
        h('b', {}, 'Als App auf den Home-Bildschirm'),
        h('div', { class: 'small muted' }, 'Dann öffnest du den Einsatzplan mit einem Tipp.'),
        h('div', { class: 'row', style: { marginTop: '.5rem' } },
          deferredPrompt ? h('button', { class: 'btn sm green', onclick: installNow }, icon('download', 16), 'Installieren') :
            h('a', { class: 'btn sm', href: '#/app' }, 'So geht’s'),
          h('button', { class: 'btn ghost sm', onclick: () => { store('mzd_hint_hidden', '1'); card.remove(); } }, 'Später')))));
  return card;
}
