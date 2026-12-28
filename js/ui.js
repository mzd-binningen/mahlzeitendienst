// Kleine Hilfsfunktionen für Oberfläche, Datum und Texte

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function mount(el) {
  const app = document.getElementById('app');
  app.replaceChildren(el);
  window.scrollTo(0, 0);
}

let toastTimer;
export function toast(msg, isErr = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), isErr ? 5000 : 2600);
}

export function errText(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Keine Verbindung. Bitte Internet prüfen und nochmals versuchen.';
  if (/Invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/Email not confirmed/i.test(m)) return 'Bitte zuerst die Bestätigungs-Mail öffnen und den Link anklicken.';
  if (/User already registered/i.test(m)) return 'Mit dieser Adresse gibt es schon ein Konto. Bitte anmelden.';
  if (/Password should be at least/i.test(m)) return 'Das Passwort muss mindestens 8 Zeichen lang sein.';
  return m;
}

export function modal(content, { wide = false, onClose } = {}) {
  const bg = h('div', { class: 'modal-bg' });
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' });
  box.append(...[].concat(content).flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  bg.append(box);
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
  const f = box.querySelector('input, textarea, select, button.primary');
  if (f) setTimeout(() => f.focus(), 30);
  return { close, box };
}

export function confirmBox(title, text, okLabel = 'OK', { danger = false } = {}) {
  return new Promise(res => {
    let done = false;
    const m = modal([
      h('h2', {}, title),
      text ? h('p', { class: 'muted' }, text) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'btn light', onclick: () => { done = true; m.close(); res(false); } }, 'Abbrechen'),
        h('button', { class: 'btn primary' + (danger ? ' danger' : ''), onclick: () => { done = true; m.close(); res(true); } }, okLabel)),
    ], { onClose: () => { if (!done) res(false); } });
  });
}

export async function busy(btn, fn) {
  const old = btn ? btn.innerHTML : null;
  if (btn) { btn.disabled = true; btn.innerHTML = '…'; }
  try { return await fn(); }
  catch (e) { toast(errText(e), true); throw e; }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = old; } }
}

// ---------- Datum ----------
export const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function d(iso) { const [y, m, dd] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, dd); }
export function iso(dt) { return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; }
export function todayIso() { return iso(new Date()); }
export function addDays(isoStr, n) { const x = d(isoStr); x.setDate(x.getDate() + n); return iso(x); }
export function fmtShort(isoStr) { const x = d(isoStr); return `${WD[x.getDay()]} ${x.getDate()}.${x.getMonth() + 1}.`; }
export function fmtDay(isoStr) { const x = d(isoStr); return `${x.getDate()}. ${MONTHS[x.getMonth()]}`; }
export function fmtLong(isoStr) { const x = d(isoStr); return `${WD_LONG[x.getDay()]}, ${x.getDate()}. ${MONTHS[x.getMonth()]}`; }
export function fmtFull(isoStr) { const x = d(isoStr); return `${WD_LONG[x.getDay()]}, ${x.getDate()}. ${MONTHS[x.getMonth()]} ${x.getFullYear()}`; }
export function fmtDate(isoStr) { if (!isoStr) return ''; const x = d(isoStr); return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}`; }
export function fmtStamp(ts) {
  if (!ts) return '';
  const x = new Date(ts);
  return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}, ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
}
export function relDay(isoStr) {
  const diff = Math.round((d(isoStr) - d(todayIso())) / 86400000);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === 2) return 'übermorgen';
  if (diff > 0 && diff < 7) return `in ${diff} Tagen`;
  if (diff >= 7 && diff < 14) return 'nächste Woche';
  return '';
}
export function weekNo(isoStr) {
  const x = d(isoStr); const t = new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()));
  const dayNum = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 86400000 + 1) / 7);
}
export function initials(name) {
  const parts = name.replace(/&/g, ' ').split(/\s+/).filter(Boolean);
  if (/\d/.test(name)) return parts[0][0] + parts[parts.length - 1];
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

export const CODE_LABEL = {
  '1': 'Einsatz', 'E': 'Ersatz', 'F': 'Abwesend / Ferien', 'K': 'Krank', 'S': 'Tim abwesend (Studium)',
  'WK': 'Tim im WK', 'P': 'Provisorisch', 'B': 'Bonustour (über 40 Bestellungen)', 'H': 'Homeoffice',
};
export const WISH_LABEL = { kann: 'Kann fahren', ersatz: 'Ersatz', nicht: 'Kann nicht' };

export function legend() {
  return h('div', { class: 'legend small' },
    h('span', {}, h('b', { class: 'code-1' }, '1'), 'Einsatz'),
    h('span', {}, h('b', { class: 'code-E' }, 'E'), 'Ersatz'),
    h('span', {}, h('b', { class: 'code-F' }, 'F'), 'Abwesend/Ferien'),
    h('span', {}, h('b', { class: 'code-K' }, 'K'), 'Krank'),
    h('span', {}, h('b', { class: 'code-S' }, 'S'), 'Tim abwesend (Studium)'),
    h('span', {}, h('b', { class: 'code-WK' }, 'WK'), 'Tim WK'));
}

export function store(key, val) {
  try {
    if (val === undefined) return localStorage.getItem(key);
    if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val);
  } catch { return null; }
}

// Inhalt ersetzen; Arrays werden geglättet, null/false weggelassen
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
}

// Logo: Spitex-Bogen in Blau/Grün + Schriftzug «Mahlzeitendienst Binningen»
export function brand(size = '', href = null) {
  const el = document.createElement(href ? 'a' : 'div');
  el.className = 'brand' + (size ? ' ' + size : '');
  if (href) el.href = href;
  el.innerHTML = '<img class="mark" src="img/mark.svg" alt="">' +
    '<span class="word"><b>Mahlzeitendienst</b><span>Binningen</span></span>';
  return el;
}

// Seitenformat für den Druck (Plan quer, Anleitung hoch)
export function pageSize(orientation) {
  let st = document.getElementById('page-size');
  if (!st) { st = document.createElement('style'); st.id = 'page-size'; document.head.append(st); }
  st.textContent = orientation === 'landscape-print' ? '@page { size: A4 landscape; margin: 0; }'
    : `@page { size: A4 ${orientation}; margin: ${orientation === 'landscape' ? '8mm' : '12mm'}; }`;
}
