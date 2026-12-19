// «Als App speichern»: Anleitung für iPhone/iPad und Android
import { h, fill, mount, brand, store, toast, pageSize } from './ui.js';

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

// kleine Symbole, wie sie im Browser aussehen
const ICON = {
  share: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>',
  dots3h: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  dots3v: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
  addsq: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  install: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 8v6M9 11l3 3 3-3"/></svg>',
  menu: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  safari: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z" fill="currentColor"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  chrome: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5h8M9 14l-4 6.5M15 14l-3.5 7"/></svg>',
};
const ico = name => { const s = h('span', { class: 'step-ico' }); s.innerHTML = ICON[name]; return s; };

function steps(list) {
  return h('ol', { class: 'steps' }, list.map(([icon, title, text], i) => h('li', {},
    h('span', { class: 'step-num' }, i + 1),
    icon ? ico(icon) : h('span', { class: 'step-ico empty' }),
    h('div', {}, h('b', {}, title), text ? h('div', { class: 'small muted' }, text) : null))));
}

export function guideApple() {
  return h('div', { class: 'guide' },
    h('h3', {}, '🍎 iPhone und iPad'),
    steps([
      ['safari', 'Link in Safari öffnen', 'mzd-binningen.github.io/mahlzeitendienst – bitte in Safari, nicht in WhatsApp oder einer anderen App.'],
      ['share', 'Auf «Teilen» tippen', 'Das Viereck mit dem Pfeil nach oben, unten in der Mitte (iPad: oben rechts). Siehst du es nicht, zuerst auf die drei Punkte ⋯ tippen.'],
      ['addsq', '«Zum Home-Bildschirm» wählen', 'Dafür in der Liste etwas nach unten wischen.'],
      ['check', 'Oben rechts auf «Hinzufügen» tippen', 'Jetzt ist das blau-grüne Symbol «MZD Plan» auf deinem Home-Bildschirm.'],
    ]));
}
export function guideAndroid() {
  return h('div', { class: 'guide' },
    h('h3', {}, '🤖 Android (z. B. Samsung)'),
    steps([
      ['chrome', 'Link in Chrome öffnen', 'mzd-binningen.github.io/mahlzeitendienst'],
      ['dots3v', 'Oben rechts auf die drei Punkte ⋮ tippen', 'Im Samsung-Browser: unten rechts auf die drei Striche ☰.'],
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
    h('button', { class: 'btn on-dark', onclick: installNow }, '📲 Jetzt installieren')) : null;
  mount(h('div', { class: 'd-shell guide-page' },
    h('div', { class: 'd-top no-print' }, brand('', '#/'), h('a', { class: 'btn ghost sm', href: history.length > 1 ? 'javascript:history.back()' : '#/' }, '‹ Zurück')),
    h('div', { class: 'print-only' }, brand('lg')),
    h('h1', { class: 'd-hello' }, 'Den Einsatzplan als App speichern'),
    h('div', { class: 'app-intro' },
      h('div', { class: 'app-icon-demo' }, h('img', { src: 'img/icon-180.png', alt: 'App-Symbol' }), h('span', {}, 'MZD Plan')),
      h('p', {}, 'So hast du den Einsatzplan mit einem Tipp auf dem Home-Bildschirm – wie eine richtige App, mit diesem blau-grünen Symbol.'),
      h('div', { class: 'print-only qr-box' }, h('img', { src: 'img/qr.png', alt: 'QR-Code' }), h('span', { class: 'small' }, 'Mit der Handy-Kamera scannen'))),
    isStandalone() ? h('div', { class: 'banner live' }, '✅ Du benutzt den Einsatzplan bereits als App. Alles erledigt!') : null,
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
      h('button', { class: 'btn light', onclick: () => window.print() }, '🖨 Anleitung drucken'),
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
          deferredPrompt ? h('button', { class: 'btn sm green', onclick: installNow }, '📲 Installieren') :
            h('a', { class: 'btn sm', href: '#/app' }, 'So geht’s'),
          h('button', { class: 'btn ghost sm', onclick: () => { store('mzd_hint_hidden', '1'); card.remove(); } }, 'Später')))));
  return card;
}
