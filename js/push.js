// Push-Benachrichtigungen ein- und ausschalten (Fahrer und Büro)
import { h, fill, toast, errText, store } from './ui.js';
import { icon } from './icons.js';
import { rpc, driver, SUPA } from './api.js';
import { isStandalone, platform } from './install.js';

let regPromise = null;
export function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  if (!regPromise) regPromise = navigator.serviceWorker.register('sw.js').catch(() => null);
  return regPromise;
}
navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', e => {
  if (e.data && e.data.open) location.href = e.data.open;
});

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Zustand auf diesem Gerät
export async function pushState() {
  if (platform() === 'apple' && !isStandalone()) return 'ios-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registerSW();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function publicKey() {
  let k = await rpc('push_public_key');
  if (!k) {
    const r = await fetch(SUPA.url + '/functions/v1/push', { headers: { apikey: SUPA.key } });
    k = (await r.json()).publicKey;
  }
  if (!k) throw new Error('Benachrichtigungen sind noch nicht eingerichtet.');
  return k;
}
function b64ToBytes(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

export async function enablePush(role) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt.');
  const reg = await registerSW();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(await publicKey()) });
  const json = sub.toJSON();
  if (role === 'staff') await rpc('s_push_subscribe', { p_sub: json });
  else await driver.call('d_push_subscribe', { p_sub: json });
}

export async function disablePush(role) {
  const reg = await registerSW();
  const sub = reg && await reg.pushManager.getSubscription();
  if (!sub) return;
  try {
    if (role === 'staff') await rpc('s_push_unsubscribe', { p_endpoint: sub.endpoint });
    else await driver.call('d_push_unsubscribe', { p_endpoint: sub.endpoint });
  } catch { }
  await sub.unsubscribe();
}

// Karte mit Schalter, für «Konto» (Fahrer) und «Nachrichten» (Büro)
export function pushCard(role) {
  const card = h('div', { class: 'card push-card' }, h('p', { class: 'muted' }, 'Wird geprüft …'));
  const what = role === 'staff'
    ? 'Neue Nachrichten von Fahrerinnen und Fahrern und neue Anfragen erscheinen als Mitteilung auf diesem Gerät.'
    : 'Du bekommst eine Mitteilung aufs Handy bei neuen Nachrichten, Änderungen an deinen Einsätzen, einem neuen Plan und wenn du eintragen sollst.';
  const draw = async () => {
    const st = await pushState();
    const head = h('div', { class: 'row', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
      h('span', { class: 'push-ic' + (st === 'on' ? ' on' : '') }, icon('bell', 22)),
      h('div', { class: 'grow' }, h('h2', {}, 'Benachrichtigungen'), h('p', { class: 'small muted', style: { margin: 0 } }, what)));
    let action;
    if (st === 'on') {
      action = h('div', { class: 'row' }, h('span', { class: 'pill green' }, icon('check', 12), ' auf diesem Gerät eingeschaltet'),
        h('button', { class: 'btn ghost sm', onclick: async e => { e.target.disabled = true; await disablePush(role); toast('Benachrichtigungen ausgeschaltet'); draw(); } }, 'Ausschalten'));
    } else if (st === 'off') {
      action = h('button', { class: 'btn green', onclick: async e => {
        e.currentTarget.disabled = true;
        try { await enablePush(role); toast('Benachrichtigungen eingeschaltet'); } catch (err) { toast(errText(err), true); }
        draw();
      } }, icon('bell', 18), 'Benachrichtigungen einschalten');
    } else if (st === 'ios-install') {
      action = h('div', { class: 'banner info', style: { margin: 0 } }, 'Auf dem iPhone und iPad gibt es Benachrichtigungen nur, wenn der Einsatzplan als App auf dem Home-Bildschirm gespeichert ist. ',
        h('a', { href: '#/app' }, 'So geht’s'), ' – danach die App öffnen und hier einschalten.');
    } else if (st === 'denied') {
      action = h('div', { class: 'banner warn', style: { margin: 0 } }, 'Benachrichtigungen sind für diese Seite blockiert. Bitte in den Einstellungen des Handys bzw. Browsers für «MZD Einsatzplan» wieder erlauben.');
    } else {
      action = h('div', { class: 'banner warn', style: { margin: 0 } }, 'Dieser Browser unterstützt keine Benachrichtigungen. Auf Android bitte Chrome verwenden.');
    }
    fill(card, head, h('div', { style: { marginTop: '.8rem' } }, action));
  };
  draw();
  return card;
}

// kleiner Hinweis auf der Fahrer-Startseite
export async function pushHint() {
  if (store('mzd_push_hint_hidden') === '1') return null;
  const st = await pushState();
  if (st !== 'off') return null;
  const card = h('div', { class: 'card push-hint' },
    h('div', { class: 'row', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
      h('span', { class: 'push-ic' }, icon('bell', 22)),
      h('div', { class: 'grow' }, h('b', {}, 'Benachrichtigungen einschalten?'),
        h('div', { class: 'small muted' }, 'Dann erfährst du sofort von Änderungen und neuen Nachrichten.'),
        h('div', { class: 'row', style: { marginTop: '.5rem' } },
          h('button', { class: 'btn sm green', onclick: async e => {
            e.currentTarget.disabled = true;
            try { await enablePush('driver'); toast('Benachrichtigungen eingeschaltet'); card.remove(); } catch (err) { toast(errText(err), true); e.currentTarget.disabled = false; }
          } }, icon('bell', 16), 'Einschalten'),
          h('button', { class: 'btn ghost sm', onclick: () => { store('mzd_push_hint_hidden', '1'); card.remove(); } }, 'Später')))));
  return card;
}
