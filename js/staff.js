// Bereich für Admin (Tim) und Zentrale Dienste (Spitex)
import { h, fill, mount, toast, errText, modal, confirmBox, busy, d, iso, todayIso, addDays, fmtShort, fmtLong, fmtFull,
  fmtDate, fmtStamp, WD, MONTHS, CODE_LABEL, WISH_LABEL, legend, brand, initials } from './ui.js';
import { sb, rpc } from './api.js';
import { planTable, key, istCount, monthsOf } from './plan-table.js';
import { icon } from './icons.js';
import { themeButton, themeControl } from './theme.js';
import { renderBubbles } from './driver.js';
import { pushCard } from './push.js';
import { loadAvatars, avatar, avatarsNow, setOwnAvatar } from './avatar.js';
const staffAvatars = (force) => loadAvatars(() => rpc('s_avatars'), force);

let me = null;          // { email, name, role }
let openReq = 0;
let unreadMsg = 0;
let threadTimer = null;
const isAdmin = () => me && me.role === 'admin';
const STATUS = { entwurf: 'Entwurf', offen: 'Offen zum Eintragen', planung: 'In Planung', veroeffentlicht: 'Veröffentlicht' };
const statusPill = s => h('span', { class: 'status ' + s }, STATUS[s]);

// ---------------- Zugang ----------------
export async function staffRoute(parts) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return viewLogin();
  if (!me) {
    try { me = await rpc('s_me'); } catch (e) { me = null; }
    if (!me || !me.approved) { const pending = !!me; me = null; return viewNoAccess(session.user.email, pending); }
  }
  const [page, arg, arg2] = parts;
  clearInterval(threadTimer);
  try { unreadMsg = await rpc('s_unread'); } catch { }
  switch (page) {
    case 'nachrichten': return viewMessages(arg);
    case undefined: case '': return viewDashboard();
    case 'periode': return viewPeriod(arg, arg2);
    case 'anfragen': return viewRequests();
    case 'fahrer': return viewDrivers();
    case 'abrechnung': return viewBilling(arg);
    case 'einstellungen': return isAdmin() ? viewSettings() : viewDashboard();
    default: return viewDashboard();
  }
}
export function resetStaff() { me = null; }

function viewLogin(mode = 'login') {
  const email = h('input', { type: 'email', autocomplete: 'username', placeholder: 'vorname.nachname@spitex-abs.ch' });
  const pw = h('input', { type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password' });
  const msg = h('div');
  const submit = async e => {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector('button[type=submit]');
    fill(msg, );
    await busy(btn, async () => {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
        if (error) throw error;
        me = null; staffRoute([]);
      } else if (mode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: pw.value,
          options: { emailRedirectTo: location.origin + location.pathname + '?admin' } });
        if (error) throw error;
        if (data.session) { me = null; staffRoute([]); }
        else fill(msg, h('div', { class: 'banner live' }, 'Fast geschafft: Wir haben dir eine Mail geschickt. Bitte den Link darin anklicken, danach kannst du dich hier anmelden.'));
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname + '?admin' });
        if (error) throw error;
        fill(msg, h('div', { class: 'banner live' }, 'Falls die Adresse bekannt ist, kommt gleich eine Mail mit einem Link zum Zurücksetzen.'));
      }
    }).catch(() => {});
  };
  mount(h('div', { class: 'login-wrap' }, h('div', { class: 'card login-card' },
    h('div', { style: { marginBottom: '1.2rem' } }, brand('lg')),
    h('h1', {}, mode === 'login' ? 'Zentrale Dienste & Admin' : mode === 'signup' ? 'Zugang einrichten' : 'Passwort vergessen'),
    mode === 'signup' ? h('p', { class: 'muted small' }, 'Nur für eingeladene Personen der Spitex. Bitte genau die Adresse verwenden, die Tim freigeschaltet hat.') : null,
    h('form', { onsubmit: submit },
      h('div', { class: 'field' }, h('label', {}, 'E-Mail'), email),
      mode !== 'reset' ? h('div', { class: 'field' }, h('label', {}, mode === 'signup' ? 'Neues Passwort (mind. 8 Zeichen)' : 'Passwort'), pw) : null,
      h('button', { class: 'btn block', type: 'submit' }, mode === 'login' ? 'Anmelden' : mode === 'signup' ? 'Zugang erstellen' : 'Link senden')),
    msg,
    h('div', { class: 'row between small', style: { marginTop: '1rem' } },
      mode === 'login' ? h('a', { href: 'javascript:void 0', onclick: () => viewLogin('signup') }, 'Erstes Mal hier?') : h('a', { href: 'javascript:void 0', onclick: () => viewLogin('login') }, 'Zur Anmeldung'),
      mode === 'login' ? h('a', { href: 'javascript:void 0', onclick: () => viewLogin('reset') }, 'Passwort vergessen?') : null),
    h('p', { class: 'small muted', style: { marginTop: '1.4rem' } }, h('a', { href: '#/' }, '‹ Zur Ansicht für Fahrerinnen und Fahrer')))));
}

function viewNoAccess(email, pending) {
  mount(h('div', { class: 'login-wrap' }, h('div', { class: 'card login-card' },
    h('h1', {}, pending ? 'Fast geschafft' : 'Noch nicht freigeschaltet'),
    h('p', {}, pending ? `Dein Zugang (${email}) ist registriert und muss jetzt noch von Tim bestätigt werden.`
      : `Du bist als ${email} angemeldet, hast aber noch keinen Zugang zum Einsatzplaner.`),
    h('p', { class: 'muted' }, pending ? 'Gib Tim kurz Bescheid. Sobald er bestätigt hat, auf «Nochmals prüfen» klicken.'
      : 'Bitte Tim bitten, deine Adresse unter «Einstellungen → Zugänge» freizuschalten. Danach diese Seite neu laden.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { me = null; staffRoute([]); } }, 'Nochmals prüfen'),
      h('button', { class: 'btn light', onclick: async () => { await sb.auth.signOut(); me = null; viewLogin(); } }, 'Abmelden')))));
}

export function passwordRecoveryModal() {
  const pw = h('input', { type: 'password', autocomplete: 'new-password' });
  const m = modal([h('h2', {}, 'Neues Passwort setzen'),
    h('div', { class: 'field' }, h('label', {}, 'Neues Passwort (mind. 8 Zeichen)'), pw),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async e => {
      await busy(e.target, async () => { const { error } = await sb.auth.updateUser({ password: pw.value }); if (error) throw error; });
      m.close(); toast('Passwort gespeichert'); location.hash = '#/admin';
    } }, 'Speichern'))]);
}

// ---------------- Rahmen ----------------
function shell(active, ...content) {
  const items = [['', 'home', 'Übersicht'], ['anfragen', 'inbox', 'Anfragen'], ['nachrichten', 'chats', 'Nachrichten'], ['fahrer', 'users', 'Fahrer'], ['abrechnung', 'wallet', 'Abrechnung']];
  if (isAdmin()) items.push(['einstellungen', 'settings', 'Einstellungen']);
  const link = ([id, ico, label], mobile) => h('a', { href: '#/admin' + (id ? '/' + id : ''), class: (mobile ? 'nav ' : '') + (active === id ? 'on' : '') },
    icon(ico, 19), label,
    id === 'anfragen' && openReq ? h('span', { class: 'badge' }, openReq) : null,
    id === 'nachrichten' && unreadMsg ? h('span', { class: 'badge' }, unreadMsg) : null);
  return h('div', { class: 's-shell' },
    h('aside', { class: 's-side' },
      brand('', '#/admin'),
      h('nav', {}, items.map(i => link(i))),
      h('div', { class: 'who' }, h('b', {}, me.name || me.email), h('div', { class: 'small' }, me.role === 'admin' ? 'Admin' : 'Zentrale Dienste'),
        h('div', { class: 'row', style: { gap: '.4rem', marginTop: '.5rem' } }, h('button', { onclick: logout }, icon('logout', 15), ' Abmelden'), themeButton()))),
    h('div', { style: { minWidth: 0 } },
      h('nav', { class: 'mobile-nav' }, brand('', '#/admin'), items.map(i => link(i, true)), themeButton('nav'), h('a', { class: 'nav', href: 'javascript:void 0', onclick: logout }, icon('logout', 18), 'Abmelden')),
      h('main', { class: 's-main' }, ...content)));
}
async function logout() { await sb.auth.signOut(); me = null; location.hash = '#/admin'; viewLogin(); }
const loading = () => h('p', { class: 'muted' }, 'Wird geladen …');

// ---------------- Übersicht ----------------
async function viewDashboard() {
  const body = h('div', {}, loading());
  mount(shell('', body));
  let o;
  try { o = await rpc('s_overview'); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  openReq = o.open_requests;
  mount(shell('', body));
  const periods = o.periods;
  const absences = await rpc('s_absences').catch(() => []);
  const soon = absences.filter(a => a.start_date <= addDays(o.today, 45));
  const open = periods.filter(p => p.status === 'offen');
  fill(body, 
    h('div', { class: 's-head' },
      h('div', {}, h('div', { class: 'muted small' }, fmtFull(o.today)), h('h1', {}, `Grüezi ${(me.name || '').split(' ')[0]}`)),
      h('button', { class: 'btn', onclick: () => newPeriodModal(periods) }, icon('plus', 18), 'Neue Periode eröffnen')),
    h('div', { class: 'cards' },
      h('a', { class: 'card', href: '#/admin/anfragen', style: { textDecoration: 'none', color: 'inherit' } },
        h('div', { class: 'kicker' }, 'Offene Anfragen'), h('div', { class: 'stat', style: { color: o.open_requests ? 'var(--amber)' : 'var(--c1)' } }, o.open_requests),
        h('div', { class: 'small muted' }, o.open_requests ? 'warten auf Bestätigung' : 'alles erledigt')),
      h('div', { class: 'card' },
        h('div', { class: 'kicker' }, 'Lücken nächste 3 Wochen'), h('div', { class: 'stat', style: { color: o.gaps.length ? 'var(--warn)' : 'var(--c1)' } }, o.gaps.length),
        h('div', { class: 'small muted' }, o.gaps.length ? o.gaps.slice(0, 4).map(g => `${fmtShort(g.date)} (${g.ist}/${g.required})`).join(' · ') : 'alle Tage besetzt')),
      isAdmin() ? backupCard(o.last_backup_at) : null,
      ...open.map(p => h('a', { class: 'card', href: '#/admin/periode/' + p.id, style: { textDecoration: 'none', color: 'inherit' } },
        h('div', { class: 'kicker' }, 'Rücklauf ' + p.title), h('div', { class: 'stat' }, `${p.submitted}/${o.active_drivers}`),
        h('div', { class: 'small muted' }, p.deadline ? 'Eintragen bis ' + fmtDate(p.deadline) : 'haben eingetragen')))),
    o.gaps.length ? h('div', { class: 'card' }, h('h2', {}, 'Unterbesetzte Tage'),
      h('ul', { class: 'list' }, o.gaps.map(g => h('li', {}, h('div', { class: 'when' }, fmtShort(g.date)),
        h('div', { class: 'grow' }, h('span', { class: 'pill red' }, `${g.ist} von ${g.required}`)),
        h('a', { class: 'btn ghost sm', href: '#/admin/periode/' + periodOf(periods, g.date) + '/' + g.date.slice(0, 7) }, 'Im Plan öffnen'))))) : null,
    soon.length ? h('div', { class: 'card' }, h('h2', {}, 'Ferien in den nächsten Wochen'),
      h('ul', { class: 'list' }, soon.map(a => h('li', {}, h('span', { class: 'chg-ic', style: { background: 'var(--cF-bg)', color: 'var(--cF)' } }, icon('calX', 17)),
        h('div', { class: 'grow' }, h('b', {}, a.driver), h('div', { class: 'small muted' }, `${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}${a.note ? ' · ' + a.note : ''}`)))))) : null,
    h('h2', { style: { marginTop: '1.2rem' } }, 'Perioden'),
    h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Periode'), h('th', {}, 'Status'), h('th', {}, 'Rücklauf'), h('th', {}, 'Offene Lücken'), h('th', {}, 'Stand'))),
      h('tbody', {}, periods.length ? periods.map(p => h('tr', { class: 'click', onclick: () => (location.hash = '#/admin/periode/' + p.id) },
        h('td', {}, h('b', {}, p.title), h('div', { class: 'small muted' }, `${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}`)),
        h('td', {}, p.billed_at ? h('span', { class: 'status abgerechnet' }, icon('checkCircle', 13), ' Abgerechnet') : statusPill(p.status)),
        h('td', {}, p.status === 'offen' || p.status === 'planung' ? `${p.submitted} / ${o.active_drivers}` : '–'),
        h('td', {}, p.missing ? h('span', { class: 'pill red' }, p.missing) : h('span', { class: 'pill green' }, '0')),
        h('td', { class: 'small' }, p.status === 'veroeffentlicht' ? `Version ${p.version} · ${fmtStamp(p.changed_at)}` : '')))
        : h('tr', {}, h('td', { colspan: 5, class: 'empty' }, 'Noch keine Perioden.'))))));
}
function periodOf(periods, date) { const p = periods.find(p => p.start_date <= date && p.end_date >= date); return p ? p.id : ''; }

function newPeriodModal(periods) {
  const last = periods.map(p => p.end_date).sort().pop();
  let start = last ? addDays(last, 1) : todayIso().slice(0, 8) + '01';
  const sd = d(start); if (sd.getDate() !== 1) { sd.setMonth(sd.getMonth() + 1, 1); start = iso(sd); }
  const endOf = s => { const x = d(s); x.setMonth(x.getMonth() + 2, 0); return iso(x); };
  const titleOf = (s, e) => { const a = d(s), b = d(e); return a.getMonth() === b.getMonth() ? `${MONTHS[a.getMonth()]} ${a.getFullYear()}` :
    `${MONTHS[a.getMonth()]} – ${MONTHS[b.getMonth()]} ${b.getFullYear()}`; };
  const fStart = h('input', { type: 'date', value: start });
  const fEnd = h('input', { type: 'date', value: endOf(start) });
  const fTitle = h('input', { type: 'text', value: titleOf(start, endOf(start)) });
  const deadOf = st0 => { const a = addDays(st0, -14), b = addDays(todayIso(), 7); return a > b ? a : b; };
  const fDead = h('input', { type: 'date', value: deadOf(start) });
  const fNote = h('textarea', { placeholder: 'z. B. Bitte auch die Fasnachtsferien beachten.' });
  fStart.onchange = () => { fEnd.value = endOf(fStart.value); fTitle.value = titleOf(fStart.value, fEnd.value); fDead.value = deadOf(fStart.value); };
  fEnd.onchange = () => { fTitle.value = titleOf(fStart.value, fEnd.value); };
  const m = modal([
    h('h2', {}, 'Neue Periode eröffnen'),
    h('p', { class: 'muted small' }, 'Wochenenden und Feiertage (BL) werden automatisch als «kein Dienst» markiert. Die Periode startet als Entwurf; zum Eintragen öffnest du sie im nächsten Schritt.'),
    h('div', { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Von'), fStart),
      h('div', { class: 'field' }, h('label', {}, 'Bis'), fEnd),
      h('div', { class: 'field full' }, h('label', {}, 'Titel'), fTitle),
      h('div', { class: 'field' }, h('label', {}, 'Eintragen bis'), fDead),
      h('div', { class: 'field full' }, h('label', {}, 'Hinweis für die Fahrer (freiwillig)'), fNote)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async e => {
        const id = await busy(e.target, () => rpc('s_create_period', { p_start: fStart.value, p_end: fEnd.value, p_title: fTitle.value, p_deadline: fDead.value || null, p_note: fNote.value }));
        m.close(); toast('Periode erstellt'); location.hash = '#/admin/periode/' + id;
      } }, 'Erstellen'))]);
}

// ---------------- Teams-Text für unterbesetzte Tage ----------------
function teamsModal(p, days, drivers) {
  const months = monthsOf(days);
  const today = todayIso();
  const nowMk = todayIso().slice(0, 7);
  const opt = { range: st.month === 'alle' ? 'alle' : (st.month < nowMk && months.has(nowMk) ? nowMk : st.month), future: true };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const link = location.origin + location.pathname;
  const preview = h('div', { class: 'teams-preview', contenteditable: 'true', spellcheck: 'false' });
  const info = h('p', { class: 'small muted' });
  const rangeBox = h('div', { class: 'row', style: { flexWrap: 'wrap' } });
  const futureBox = h('input', { type: 'checkbox', checked: true, onchange: e => { opt.future = e.target.checked; draw(); } });

  const draw = () => {
    fill(rangeBox, [...months.keys()].map(mk => h('button', { class: 'chip' + (opt.range === mk ? ' on' : ''), onclick: () => { opt.range = mk; draw(); } }, MONTHS[+mk.slice(5) - 1])),
      months.size > 1 ? h('button', { class: 'chip' + (opt.range === 'alle' ? ' on' : ''), onclick: () => { opt.range = 'alle'; draw(); } }, 'Ganze Periode') : null);
    const list = (opt.range === 'alle' ? days : months.get(opt.range) || [])
      .filter(x => !x.closed && (!opt.future || x.date >= today))
      .map(x => ({ day: x, on: drivers.filter(dr => (st.cells.get(key(x.date, dr.id)) || {}).p === '1').map(dr => dr.name) }))
      .filter(x => x.on.length < x.day.required);
    const label = opt.range === 'alle' ? p.title : `${MONTHS[+opt.range.slice(5) - 1]} ${opt.range.slice(0, 4)}`;
    if (!list.length) {
      preview.innerHTML = `<p>Im ${esc(label)} sind alle Tage besetzt${opt.future ? ' (ab heute)' : ''}. Es braucht keinen Aufruf.</p>`;
      info.textContent = 'Keine unterbesetzten Tage gefunden.';
      return;
    }
    const parts = [`<p><b>Mahlzeitendienst – wir suchen noch Fahrerinnen und Fahrer (${esc(label)})</b></p>`,
      `<p>Hallo zusammen<br>An diesen Tagen fehlt uns noch jemand. Der Einsatz ist jeweils von 11 bis 13 Uhr.</p>`];
    const und = n => n.length > 1 ? n.slice(0, -1).join(', ') + ' und ' + n[n.length - 1] : n[0];
    const items = list.map(({ day, on }) => {
      const miss = day.required - on.length;
      const wd = fmtFull(day.date).split(',')[0];
      const who = on.length ? `es fahr${on.length === 1 ? 't' : 'en'} ${und(on)}` : 'es fährt noch niemand';
      return `<li>${esc(wd)}, ${esc(fmtDate(day.date))}, es braucht noch ${miss} Fahrer, ${esc(who)}${day.note ? ` (${esc(day.note)})` : ''}</li>`;
    });
    parts.push(`<ul>${items.join('')}</ul>`);
    parts.push(`<p>Wer an einem dieser Tage fahren kann, trägt sich bitte im Tool ein oder meldet sich im Büro. Vielen Dank!<br><a href="${esc(link)}">${esc(link)}</a></p>`);
    preview.innerHTML = parts.join('');
    const total = list.reduce((a, x) => a + x.day.required - x.on.length, 0);
    info.textContent = `${list.length} Tag${list.length > 1 ? 'e' : ''} unterbesetzt, insgesamt fehl${total === 1 ? 't 1 Einsatz' : `en ${total} Einsätze`}. Du kannst den Text unten noch anpassen.`;
  };

  // Text so aufbereiten, dass Teams beim Einfügen echte Aufzählungspunkte zeigt
  const plain = () => {
    const out = [];
    for (const el of preview.childNodes) {
      if (el.nodeName === 'UL') { for (const li of el.querySelectorAll('li')) out.push('• ' + li.innerText.trim()); out.push(''); }
      else { const t = (el.innerText ?? el.textContent).trim(); if (t) out.push(t, ''); }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  };
  const copy = async btn => {
    const html = preview.innerHTML, text = plain();
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    } catch {
      try { await navigator.clipboard.writeText(text); }
      catch { const r = document.createRange(); r.selectNodeContents(preview); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); sel.removeAllRanges(); }
    }
    toast('Text kopiert – jetzt in Teams einfügen');
    btn.textContent = 'Kopiert ✓'; setTimeout(() => { btn.textContent = 'Text kopieren'; }, 2000);
  };

  const m = modal([h('h2', {}, 'Teams-Text: unterbesetzte Tage'),
    h('div', { class: 'field' }, h('label', {}, 'Zeitraum'), rangeBox),
    h('label', { class: 'check' }, futureBox, 'Nur Tage ab heute'),
    info, preview,
    h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Schliessen'),
      h('button', { class: 'btn primary', onclick: e => copy(e.currentTarget) }, 'Text kopieren'))], { wide: true });
  draw();
}

// ---------------- Planung ----------------
const st = { data: null, cells: null, mode: 'plan', month: null, reqs: new Set(), pending: 0 };

async function viewPeriod(id, month) {
  const body = h('div', {}, loading());
  mount(shell('', body));
  try { await loadPeriod(id); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  const months = [...monthsOf(st.data.days).keys()];
  st.month = month && (months.includes(month) || month === 'alle') ? month : (st.month && months.includes(st.month) ? st.month : months[0]);
  if (st.data.period.id !== id) st.mode = 'plan';
  drawPeriod(body);
}
async function loadPeriod(id) {
  const [data] = await Promise.all([rpc('s_period', { p_period: id }), staffAvatars()]);
  if (!st.data || st.data.period.id !== id) st.mode = data.period.status === 'offen' ? 'wish' : 'plan';
  st.data = data;
  st.cells = new Map(data.cells.map(c => [key(c.t, c.d), { w: c.w, p: c.p, n: c.n }]));
  st.reqs = new Set(data.requests.map(r => key(r.date, r.driver_id)));
  st.billed = await rpc('s_period_billed', { p_period: id }).catch(() => null);
}

function drawPeriod(body) {
  const { period: p, days, drivers } = st.data;
  const months = monthsOf(days);
  const shownDays = st.month === 'alle' ? days : months.get(st.month);
  const activeDrivers = drivers.filter(x => x.active);
  const saving = h('span', { class: 'saving' });
  const live = p.status === 'veroeffentlicht';
  const steps = ['entwurf', 'offen', 'planung', 'veroeffentlicht'];
  const cur = steps.indexOf(p.status);
  const gridWrap = h('div', { class: 'grid-wrap' });
  const openDays = days.filter(x => !x.closed);
  const gaps = openDays.filter(x => istCount(st.cells, x.date, drivers) < x.required).length;

  const next = {
    entwurf: ['offen', 'Für Eintragungen öffnen', 'Die Fahrerinnen und Fahrer sehen die Umfrage ab sofort auf ihrer Startseite.'],
    offen: ['planung', 'Eintragen schliessen & planen', 'Danach können die Fahrer ihre Angaben nicht mehr selbst ändern.'],
    planung: ['veroeffentlicht', 'Plan veröffentlichen', gaps ? `Achtung: ${gaps} Tage sind noch unterbesetzt. Trotzdem veröffentlichen?` : 'Alle Fahrer sehen danach den Plan und ihre Einsätze.'],
    veroeffentlicht: null,
  }[p.status];
  const back = { offen: 'entwurf', planung: 'offen', veroeffentlicht: 'planung' }[p.status];

  const redraw = () => {
    const sc = gridWrap.scrollTop, sl = gridWrap.scrollLeft;
    const focused = document.activeElement && document.activeElement.dataset ? { t: document.activeElement.dataset.date, d: document.activeElement.dataset.driver } : null;
    fill(gridWrap, planTable({ days: shownDays, drivers, cells: st.cells, editable: true, mode: st.mode, requests: st.reqs,
      onCell: (td, day, dr) => cellPop(td, day, dr, apply), onSum: (el, day) => dayPop(el, day), onKey }));
    gridWrap.scrollTop = sc; gridWrap.scrollLeft = sl;
    if (focused && focused.t) { const el = gridWrap.querySelector(`td[data-date="${focused.t}"][data-driver="${focused.d}"]`); if (el) el.focus(); }
  };

  const queue = []; let timer = null;
  const flush = async () => {
    const plan = queue.filter(x => x.kind === 'plan').map(x => ({ d: x.d, t: x.t, p: x.v }));
    const wish = queue.filter(x => x.kind === 'wish').map(x => ({ d: x.d, t: x.t, w: x.v }));
    queue.length = 0;
    saving.textContent = 'Speichert …';
    try {
      if (plan.length) await rpc('s_set_cells', { p_cells: plan });
      if (wish.length) await rpc('s_set_wishes', { p_period: p.id, p_items: wish });
      fill(saving, icon('check', 14), ' Gespeichert');
    } catch (e) { saving.textContent = ''; toast(errText(e), true); await loadPeriod(p.id); redraw(); }
  };
  function apply(dr, date, v, kind = st.mode) {
    const k = key(date, dr);
    const c = st.cells.get(k) || {};
    if (kind === 'plan') c.p = v || null; else c.w = v || null;
    st.cells.set(k, c);
    queue.push({ kind, d: dr, t: date, v: v || null });
    clearTimeout(timer); timer = setTimeout(flush, 350);
    redraw();
  }
  function onKey(e, td, day, dr) {
    const map = st.mode === 'plan'
      ? { '1': '1', e: 'E', f: 'F', k: 'K', s: 'S', p: 'P', b: 'B', h: 'H', Backspace: '', Delete: '', '0': '' }
      : { '1': 'kann', j: 'kann', e: 'ersatz', n: 'nicht', f: 'nicht', Backspace: '', Delete: '', '0': '' };
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k in map) { e.preventDefault(); apply(dr.id, day.date, map[k]); return; }
    const moves = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0], Enter: [1, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      const tr = td.parentElement, ci = [...tr.children].indexOf(td);
      let target = null;
      if (moves[e.key][0] === 0) target = tr.children[ci + moves[e.key][1]];
      else { let r = moves[e.key][0] > 0 ? tr.nextElementSibling : tr.previousElementSibling;
        while (r && !r.classList.contains('day')) r = moves[e.key][0] > 0 ? r.nextElementSibling : r.previousElementSibling;
        target = r && r.children[ci]; }
      if (target && target.classList.contains('cell')) target.focus();
    }
  }

  function dayPop(el, day) {
    const req = h('input', { type: 'number', min: 0, max: 12, value: day.required, style: { width: '5rem' } });
    const closed = h('input', { type: 'checkbox', checked: day.closed });
    const note = h('input', { type: 'text', value: day.note || '', placeholder: 'z. B. Feiertag, Ausflug' });
    const m = modal([h('h2', {}, fmtFull(day.date)),
      h('div', { class: 'field' }, h('label', {}, 'Benötigte Fahrer'), h('div', { class: 'row' },
        [3, 4, 5].map(n => h('button', { class: 'chip' + (day.required === n ? ' on' : ''), onclick: () => { req.value = n; } }, n)), req)),
      h('label', { class: 'check' }, closed, 'Kein Dienst an diesem Tag'),
      h('div', { class: 'field', style: { marginTop: '.8rem' } }, h('label', {}, 'Bemerkung'), note),
      h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
        h('button', { class: 'btn primary', onclick: async e => {
          await busy(e.target, () => rpc('s_set_day', { p_date: day.date, p_required: +req.value, p_closed: closed.checked, p_note: note.value }));
          day.required = +req.value; day.closed = closed.checked; day.note = note.value || null;
          m.close(); drawPeriod(body);
        } }, 'Speichern'))]);
  }

  const doStatus = async (to, label, text) => {
    if (!await confirmBox(label, text, 'Ja, weiter')) return;
    await busy(null, () => rpc('s_set_status', { p_period: p.id, p_status: to }));
    toast(STATUS[to]);
    await loadPeriod(p.id); if (to === 'planung') st.mode = 'plan'; drawPeriod(body);
  };

  const submitted = activeDrivers.filter(x => x.submitted_at);
  const missing = activeDrivers.filter(x => !x.submitted_at && x.billable);

  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'view-toggle' },
      h('button', { class: st.mode === 'plan' ? 'on' : '', onclick: () => { st.mode = 'plan'; drawPeriod(body); } }, 'Einsatzplan'),
      h('button', { class: st.mode === 'wish' ? 'on' : '', onclick: () => { st.mode = 'wish'; drawPeriod(body); } }, 'Verfügbarkeit')),
    h('div', { class: 'view-toggle' },
      [...months.keys()].map(mk => h('button', { class: st.month === mk ? 'on' : '', onclick: () => { st.month = mk; history.replaceState(null, '', `#/admin/periode/${p.id}/${mk}`); drawPeriod(body); } }, MONTHS[+mk.slice(5) - 1])),
      h('button', { class: st.month === 'alle' ? 'on' : '', onclick: () => { st.month = 'alle'; drawPeriod(body); } }, 'Alle')),
    st.mode === 'plan' ? h('button', { class: 'btn light sm', onclick: () => autoPlan(p, days, drivers, body) }, icon('sparkles', 17), 'Vorschlag erstellen') : null,
    h('a', { class: 'btn light sm', href: `#/druck/${p.id}/${st.month === 'alle' ? '' : st.month}`, target: '_blank' }, icon('printer', 17), 'Drucken / PDF'),
    h('button', { class: 'btn light sm', onclick: () => teamsModal(p, days, drivers) }, icon('megaphone', 17), 'Teams-Text'),
    h('button', { class: 'btn ghost sm', onclick: () => editPeriodModal(p, body) }, icon('pencil', 16), 'Periode'),
    live ? h('button', { class: 'btn ghost sm', onclick: () => logModal(p) }, icon('history', 16), 'Änderungen') : null,
    h('span', { class: 'grow' }), saving);

  fill(body, 
    h('div', { class: 's-head' },
      h('div', {}, h('a', { href: '#/admin', class: 'small' }, '‹ Übersicht'), h('h1', {}, p.title),
        h('div', { class: 'small muted' }, `${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}` + (p.deadline ? ` · Eintragen bis ${fmtDate(p.deadline)}` : '') +
          (live ? ` · Version ${p.version} vom ${fmtStamp(p.changed_at || p.published_at)}` : ''))),
      h('div', { class: 'row' },
        back ? h('button', { class: 'btn ghost sm', onclick: () => doStatus(back, 'Zurück zu «' + STATUS[back] + '»',
          p.status === 'veroeffentlicht' ? 'Der Plan ist dann für die Fahrer nicht mehr sichtbar.' : null) }, icon('undo', 16), 'Zurück') : null,
        !live && months.size > 1 && p.status !== 'entwurf' && next && next[0] !== 'veroeffentlicht'
          ? h('button', { class: 'btn light sm', onclick: () => publishModal(p, months, body) }, icon('send', 16), 'Monate veröffentlichen') : null,
        next ? h('button', { class: 'btn' + (next[0] === 'veroeffentlicht' ? ' green' : ''),
          onclick: () => next[0] === 'veroeffentlicht' && months.size > 1 ? publishModal(p, months, body) : doStatus(...next) }, icon({ offen: 'megaphone', planung: 'lock', veroeffentlicht: 'send' }[next[0]], 18), next[1]) : null)),
    h('div', { class: 'stepper' }, steps.map((s, i) => h('div', { class: 'st ' + (i < cur ? 'done' : i === cur ? 'now' : '') }, h('span', { class: 'num' }, i < cur ? icon('check', 13) : i + 1), STATUS[s]))),
    st.billed ? h('div', { class: 'banner info' }, icon('wallet', 17), ` Dieser Plan ist abgerechnet (${fmtStamp(st.billed)}). Änderungen sind weiterhin möglich, werden aber in der Abrechnung als «nach der Abrechnung geändert» angezeigt.`)
      : live ? h('div', { class: 'banner live' }, icon('checkCircle', 17), ' Dieser Plan ist veröffentlicht. Jede Änderung ist sofort für alle Fahrer sichtbar und wird protokolliert.') : null,
    p.status === 'offen' ? h('div', { class: 'banner warn' },
      icon('megaphone', 17), ` Die Umfrage ist offen: ${submitted.length} von ${activeDrivers.length} haben eingetragen.`,
      missing.length ? h('div', { class: 'small', style: { marginTop: '.3rem' } }, 'Noch nicht eingetragen: ', missing.map(x => x.name).join(', ')) : null,
      missing.length ? h('div', { style: { marginTop: '.5rem' } }, h('button', { class: 'btn sm', onclick: e => remindModal(p, e.currentTarget) }, icon('bell', 15), 'Erinnerung senden')) : null,
      h('div', { class: 'small', style: { marginTop: '.3rem' } }, p.deadline ? `Automatische Erinnerung per Push: 3 Tage vor Eintragungsschluss (${fmtDate(addDays(p.deadline, -3))}) an alle, die noch nichts eingetragen haben.` : 'Ohne Eintragungsschluss gibt es keine automatische Erinnerung.'),
      h('div', { class: 'small', style: { marginTop: '.3rem' } }, 'Wer telefonisch meldet: unter «Verfügbarkeit» direkt in die Tabelle eintragen.')) : null,
    h('details', { class: 'banner info', open: window.innerWidth > 1300 && !sessionStorage.getItem('mzd_help_closed') ? true : null,
        ontoggle: e => { try { e.target.open ? sessionStorage.removeItem('mzd_help_closed') : sessionStorage.setItem('mzd_help_closed', '1'); } catch { } } },
      h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, icon('info', 17), st.mode === 'wish' ? ' Verfügbarkeit bearbeiten – so geht’s' : ' Plan bearbeiten – so geht’s'),
      h('div', { style: { marginTop: '.4rem' } }, st.mode === 'wish'
        ? ['Hier stehen die Wünsche der Fahrer. Zelle antippen oder Tasten: ', h('b', {}, '1'), ' = kann · ', h('b', {}, 'E'), ' = Ersatz · ', h('b', {}, 'N'), ' = kann nicht · ', h('b', {}, '⌫'), ' = leer']
        : ['Hintergrundfarbe = Wunsch (grün kann, blau Ersatz, rot nicht). Zelle antippen oder Tasten: ', h('b', {}, '1'), ' Einsatz · ', h('b', {}, 'E'), ' Ersatz · ', h('b', {}, 'F'), ' abwesend · ', h('b', {}, 'K'), ' krank · ', h('b', {}, '⌫'), ' leer · Pfeiltasten zum Wechseln. Orange Rahmen = offene Anfrage. Klick auf «Besetzt» ändert die benötigte Anzahl.'])),
    toolbar, gridWrap,
    h('div', { style: { marginTop: '.6rem' } }, legend()));
  redraw();
}

function cellPop(td, day, dr, apply) {
  document.querySelectorAll('.pop').forEach(x => x.remove());
  const c = st.cells.get(key(day.date, dr.id)) || {};
  const r = td.getBoundingClientRect();
  const pop = h('div', { class: 'pop' });
  const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = e => { if (!pop.contains(e.target)) close(); };
  const pick = v => { close(); apply(dr.id, day.date, v); td.focus(); };
  pop.append(h('h4', {}, `${dr.name} · ${fmtShort(day.date)}`),
    h('div', { class: 'wishinfo' }, 'Wunsch: ', c.w ? WISH_LABEL[c.w] : 'keine Angabe', c.n ? ` – «${c.n}»` : ''));
  if (st.mode === 'plan') {
    pop.append(h('div', { class: 'codes' },
      [['1', '1 Einsatz'], ['E', 'E Ersatz'], ['F', 'F Abwesend'], ['K', 'K Krank'], ['', '– leer']].map(([v, l]) =>
        h('button', { class: (c.p || '') === v ? 'on' : '', onclick: () => pick(v) }, l))),
      h('div', { class: 'sep' }, 'Weitere'),
      h('div', { class: 'codes' }, ['S', 'WK', 'P', 'B', 'H'].map(v => h('button', { class: c.p === v ? 'on' : '', title: CODE_LABEL[v], onclick: () => pick(v) }, v))));
  } else {
    pop.append(h('div', { class: 'codes' },
      [['kann', [icon('check', 15), ' kann']], ['ersatz', 'Ersatz'], ['nicht', [icon('x', 15), ' nicht']], ['', '– leer']].map(([v, l]) =>
        h('button', { class: (c.w || '') === v ? 'on' : '', onclick: () => pick(v) }, l))));
  }
  document.body.append(pop);
  const top = Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8);
  const left = Math.min(Math.max(8, r.left - 100), window.innerWidth - 260);
  pop.style.top = top + 'px'; pop.style.left = left + 'px';
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}

// Automatischer Vorschlag: verteilt Einsätze fair auf alle, die «kann» angegeben haben
async function autoPlan(p, days, drivers, body) {
  const pool = drivers.filter(x => x.active && x.billable);
  const open = days.filter(x => !x.closed);
  const avail = new Map(pool.map(x => [x.id, open.filter(dy => (st.cells.get(key(dy.date, x.id)) || {}).w === 'kann').length]));
  const count = new Map(pool.map(x => [x.id, open.filter(dy => (st.cells.get(key(dy.date, x.id)) || {}).p === '1').length]));
  const lastDay = new Map();
  const changes = [];
  const set = (drId, date, v) => {
    const c = st.cells.get(key(date, drId)) || {}; c.p = v; st.cells.set(key(date, drId), c);
    changes.push({ d: drId, t: date, p: v });
  };
  // Tage mit wenigen Kandidaten zuerst
  const order = [...open].sort((a, b) => cand(a).length - cand(b).length || a.date.localeCompare(b.date));
  function cand(dy) { return pool.filter(x => { const c = st.cells.get(key(dy.date, x.id)) || {}; return c.w === 'kann' && !c.p; }); }
  let short = 0;
  for (const dy of order) {
    let need = dy.required - istCount(st.cells, dy.date, drivers);
    if (need <= 0) continue;
    const cs = cand(dy).map(x => {
      const ratio = count.get(x.id) / Math.max(1, avail.get(x.id));
      const prev = lastDay.get(x.id);
      const near = prev && Math.abs((d(prev) - d(dy.date)) / 86400000) <= 1 ? 0.15 : 0;
      return { x, score: ratio + near + Math.random() * 0.02 };
    }).sort((a, b) => a.score - b.score);
    for (const { x } of cs) {
      if (need <= 0) break;
      set(x.id, dy.date, '1'); count.set(x.id, count.get(x.id) + 1); lastDay.set(x.id, dy.date); need--;
    }
    if (need > 0) short++;
  }
  // Wünsche übernehmen: Ersatz → E, kann nicht → F
  for (const dy of open) for (const x of drivers) {
    const c = st.cells.get(key(dy.date, x.id)) || {};
    if (c.p) continue;
    if (c.w === 'ersatz') set(x.id, dy.date, 'E');
    else if (c.w === 'nicht') set(x.id, dy.date, 'F');
  }
  const n1 = changes.filter(c => c.p === '1').length;
  if (!changes.length) { toast('Nichts zu ergänzen – alle Tage sind bereits verteilt.'); return; }
  const ok = await confirmBox('Vorschlag übernehmen?',
    `${n1} Einsätze werden verteilt, dazu Ersatz (E) und Abwesenheiten (F) aus den Wünschen. Bereits gesetzte Zellen bleiben unverändert.` +
    (short ? ` ${short} Tage bleiben unterbesetzt (zu wenige «kann»).` : '') + ' Du kannst danach alles anpassen.', 'Übernehmen');
  if (!ok) { await loadPeriod(p.id); drawPeriod(body); return; }
  await busy(null, () => rpc('s_set_cells', { p_cells: changes }));
  toast('Vorschlag gespeichert');
  await loadPeriod(p.id); drawPeriod(body);
}

function editPeriodModal(p, body) {
  const t = h('input', { type: 'text', value: p.title });
  const dl = h('input', { type: 'date', value: p.deadline || '' });
  const note = h('textarea', {}, p.note || '');
  const m = modal([h('h2', {}, 'Periode bearbeiten'),
    h('div', { class: 'field' }, h('label', {}, 'Titel'), t),
    h('div', { class: 'field' }, h('label', {}, 'Eintragen bis'), dl),
    h('div', { class: 'field' }, h('label', {}, 'Hinweis für die Fahrer'), note),
    h('div', { class: 'actions' },
      isAdmin() && p.status !== 'veroeffentlicht' ? h('button', { class: 'btn danger light', style: { marginRight: 'auto' }, onclick: async () => {
        if (!await confirmBox('Periode löschen?', 'Alle Eintragungen dieser Periode gehen verloren.', 'Löschen', { danger: true })) return;
        await busy(null, () => rpc('a_delete_period', { p_period: p.id })); m.close(); toast('Gelöscht'); location.hash = '#/admin';
      } }, 'Löschen') : null,
      h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async e => {
        await busy(e.target, () => rpc('s_update_period', { p_period: p.id, p_title: t.value, p_deadline: dl.value || null, p_note: note.value }));
        p.title = t.value; p.deadline = dl.value || null; p.note = note.value; m.close(); drawPeriod(body);
      } }, 'Speichern'))]);
}

async function logModal(p) {
  const log = await busy(null, () => rpc('s_log', { p_period: p.id }));
  const lbl = v => v ? `${v} (${CODE_LABEL[v] || v})` : 'leer';
  modal([h('h2', {}, 'Änderungen seit Veröffentlichung'),
    log.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Wann'), h('th', {}, 'Tag'), h('th', {}, 'Fahrer'), h('th', {}, 'Änderung'), h('th', {}, 'Von'))),
      h('tbody', {}, log.map(l => h('tr', {}, h('td', { class: 'small' }, fmtStamp(l.at)), h('td', {}, fmtShort(l.date)), h('td', {}, l.driver),
        h('td', { class: 'small' }, `${lbl(l.old)} → ${lbl(l.new)}`), h('td', { class: 'small' }, l.by))))))
      : h('p', { class: 'empty' }, 'Noch keine Änderungen.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: e => e.target.closest('.modal-bg').remove() }, 'Schliessen'))], { wide: true });
}

// ---------------- Anfragen ----------------
async function viewRequests() {
  const body = h('div', {}, loading());
  mount(shell('anfragen', body));
  let list;
  try { list = await rpc('s_requests', { p_all: false }); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  openReq = list.filter(r => r.status === 'offen').length;
  mount(shell('anfragen', body));
  const reasonTxt = { abwesend: 'abwesend / Termin', krank: 'krank', anderes: 'anderer Grund' };
  const card = r => {
    const isOpen = r.status === 'offen';
    const answer = h('input', { type: 'text', placeholder: 'Antwort an die Fahrerin / den Fahrer (freiwillig)' });
    const swap = r.kind === 'tausch', taken = swap && r.taker_id;
    const after = r.kind === 'zusatz' ? r.ist + 1 : taken ? r.ist : r.ist - (r.plan === '1' ? 1 : 0);
    return h('div', { class: 'card req-card', style: { opacity: isOpen ? 1 : .7 } },
      h('div', {},
        h('div', { class: 'who' }, r.driver, ' · ', fmtFull(r.date)),
        h('div', {}, swap ? h('span', { class: 'pill blue' }, icon('swap', 12), taken ? ` Tausch: ${r.taker} übernimmt` : ' gibt Einsatz ab – noch niemand übernimmt')
          : r.kind === 'abmelden' ? h('span', { class: 'pill red' }, 'kann nicht – ' + (r.auto ? 'Ferien' : reasonTxt[r.reason] || '')) : h('span', { class: 'pill green' }, 'kann zusätzlich fahren'),
          ' ', h('span', { class: 'small muted' }, `eingegangen ${fmtStamp(r.created_at)}`)),
        r.message ? h('p', { style: { margin: '.5rem 0 0' } }, '«' + r.message + '»') : null,
        h('a', { class: 'btn ghost sm', style: { marginTop: '.3rem', marginLeft: '-.6rem' }, href: '#/admin/nachrichten/' + r.driver_id }, icon('chat', 15), 'Nachricht an ' + r.driver),
        !isOpen ? h('div', { class: 'small muted', style: { marginTop: '.4rem' } }, `${r.status === 'angenommen' ? 'Bestätigt' : r.status === 'abgelehnt' ? 'Abgelehnt' : 'Zurückgezogen'}${r.handled_by ? ' von ' + r.handled_by : ''} ${fmtStamp(r.handled_at)}${r.answer ? ' · «' + r.answer + '»' : ''}`) : null),
      h('div', { style: { textAlign: 'right' } },
        h('div', { class: 'small muted' }, 'Besetzung'),
        h('div', { class: after < r.required ? 'count-low' : 'count-ok', style: { fontSize: '1.3rem' } }, isOpen ? `${r.ist} → ${after} / ${r.required}` : `${r.ist} / ${r.required}`)),
      isOpen && taken ? h('div', { class: 'ersatz-list swap-box' }, h('div', { class: 'swap-line' },
          h('b', {}, r.driver), icon('arrowRight', 18), h('b', {}, r.taker)),
          h('div', { class: 'small muted' }, `${r.taker} hat am ${fmtStamp(r.taken_at)} zugesagt. Mit «Tausch bestätigen» wird ${r.driver} auf F und ${r.taker} auf 1 gesetzt.`)) : null,
      isOpen && (r.kind === 'abmelden' || (swap && !taken)) ? h('div', { class: 'ersatz-list' },
        h('b', { class: 'small' }, 'Mögliche Ersatzleute an diesem Tag'),
        r.ersatz.length ? h('ul', { class: 'list' }, r.ersatz.map(x => h('li', {},
          h('span', { class: 'grow' }, x.name, ' ', x.code === 'E' ? h('span', { class: 'pill blue' }, 'als Ersatz eingeteilt') : h('span', { class: 'pill green' }, 'hat «' + WISH_LABEL[x.wish] + '» angegeben')),
          h('a', { class: 'btn ghost sm', href: '#/admin/nachrichten/' + x.id, title: 'Nachricht an ' + x.name }, icon('chat', 15)),
          h('button', { class: 'btn light sm', onclick: async e => {
            await busy(e.target, () => rpc('s_set_cells', { p_cells: [{ d: x.id, t: r.date, p: '1' }] }));
            toast(`${x.name} ist am ${fmtShort(r.date)} eingeteilt`); e.target.replaceWith(h('span', { class: 'pill green' }, icon('check', 12), ' eingeteilt'));
          } }, 'Einteilen')))) : h('p', { class: 'small muted', style: { margin: '.3rem 0 0' } }, 'Niemand hat für diesen Tag «kann» oder «Ersatz» angegeben.')) : null,
      isOpen ? h('div', { style: { gridColumn: '1 / -1' } }, h('div', { class: 'row' }, h('div', { class: 'grow' }, answer),
        h('button', { class: 'btn danger light', onclick: async e => { await busy(e.target, () => rpc('s_handle_request', { p_id: r.id, p_accept: false, p_answer: answer.value })); toast('Abgelehnt'); viewRequests(); } }, 'Ablehnen'),
        h('button', { class: 'btn' + (taken ? ' green' : ''), onclick: async e => { await busy(e.target, () => rpc('s_handle_request', { p_id: r.id, p_accept: true, p_answer: answer.value }));
          toast(taken ? `Tausch bestätigt – ${r.taker} fährt am ${fmtShort(r.date)}` : r.kind === 'zusatz' ? 'Bestätigt – im Plan eingeteilt' : 'Bestätigt – im Plan auf «' + (r.reason === 'krank' ? 'K' : 'F') + '» gesetzt'); viewRequests(); } },
          taken ? 'Tausch bestätigen' : r.kind === 'zusatz' ? 'Bestätigen (einteilen)' : 'Bestätigen (abmelden)'))) : null);
  };
  const open = list.filter(r => r.status === 'offen');
  const done = list.filter(r => r.status !== 'offen');
  fill(body, 
    h('div', { class: 's-head' }, h('h1', {}, 'Anfragen')),
    h('p', { class: 'muted' }, 'Fahrerinnen und Fahrer melden hier, wenn sie an einem eingeteilten Tag nicht können, zusätzlich fahren möchten oder einen Einsatz tauschen. Erst mit deiner Bestätigung ändert sich der Plan.'),
    open.length ? open.map(card) : h('div', { class: 'card empty' }, icon('checkCircle', 28, 'big-ic'), h('div', {}, 'Keine offenen Anfragen.')),
    done.length ? [h('h2', { style: { marginTop: '1.5rem' } }, 'Erledigt (letzte 14 Tage)'), done.map(card)] : null);
}

// ---------------- Fahrer ----------------
async function viewDrivers() {
  const body = h('div', {}, loading());
  mount(shell('fahrer', body));
  let list;
  try { [list] = await Promise.all([rpc('s_drivers'), staffAvatars(true)]); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  fill(body, 
    h('div', { class: 's-head' }, h('h1', {}, 'Fahrerinnen & Fahrer'),
      isAdmin() ? h('button', { class: 'btn', onclick: () => driverModal({ active: true, billable: true }) }, icon('userPlus', 18), 'Neue Person') : null),
    h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Notiz'), h('th', {}, 'Zugang'), h('th', {}, ''))),
      h('tbody', {}, list.map(x => h('tr', { class: x.active ? '' : 'inactive' },
        h('td', {}, h('div', { class: 'name-cell' }, avatar(x.id, x.display_name, 'avatar sm'),
          h('div', {}, h('b', {}, x.display_name), x.billable ? null : h('div', { class: 'small muted' }, 'nicht abgerechnet'), x.active ? null : h('div', { class: 'small' }, 'inaktiv'),
            avatarsNow()[x.id] ? h('button', { class: 'link-btn small', onclick: async () => {
              if (!await confirmBox(`Profilbild von ${x.display_name} entfernen?`, 'Die Person kann danach unter «Konto» ein neues Bild wählen.', 'Entfernen', { danger: true })) return;
              await busy(null, () => rpc('s_remove_avatar', { p_driver: x.id })); setOwnAvatar(x.id, null); toast('Profilbild entfernt'); viewDrivers();
            } }, 'Bild entfernen') : null))),
        h('td', { class: 'small muted' }, x.note || ''),
        h('td', { class: 'small' }, x.locked ? h('span', { class: 'pill red' }, 'gesperrt') : x.has_pin ? (x.last_login ? 'zuletzt ' + fmtDate(x.last_login) : h('span', { class: 'muted' }, 'noch nie angemeldet')) : h('span', { class: 'pill amber' }, 'kein PIN')),
        h('td', { class: 'nowrap' },
          h('a', { class: 'btn ghost sm', href: '#/admin/nachrichten/' + x.id, title: 'Nachricht schreiben' }, icon('chat', 16)),
          h('button', { class: 'btn ghost sm', onclick: () => absenceModal(x), title: 'Ferien / Abwesenheiten' }, icon('calX', 16), 'Ferien'),
          h('button', { class: 'btn ghost sm', onclick: () => resetPin(x) }, 'PIN neu'),
          isAdmin() ? h('button', { class: 'btn ghost sm', onclick: () => driverModal(x) }, 'Bearbeiten') : null)))))),
    h('p', { class: 'small muted', style: { marginTop: '1rem' } }, 'Link für die Fahrerinnen und Fahrer: ', h('b', {}, location.origin + location.pathname)));
}

async function resetPin(x) {
  if (!await confirmBox(`Neuen PIN für ${x.display_name}?`, 'Der bisherige PIN funktioniert danach nicht mehr, und die Person wird auf allen Geräten abgemeldet.', 'Neuen PIN erstellen')) return;
  const pin = await busy(null, () => rpc('s_reset_pin', { p_driver: x.id }));
  modal([h('h2', {}, `Neuer PIN für ${x.display_name}`), h('div', { class: 'big-pin' }, pin),
    h('p', { class: 'muted small' }, 'Bitte jetzt notieren und der Person mitteilen. Der PIN wird nur dieses eine Mal angezeigt. Sie kann ihn danach unter «Konto» selbst ändern.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: e => { e.target.closest('.modal-bg').remove(); viewDrivers(); } }, 'Notiert'))]);
}

function driverModal(x) {
  const f = {};
  const field = (k, label, type = 'text', full = false) => {
    f[k] = h('input', { type, value: x[k] || '' });
    return h('div', { class: 'field' + (full ? ' full' : '') }, h('label', {}, label), f[k]);
  };
  const active = h('input', { type: 'checkbox', checked: x.active !== false });
  const billable = h('input', { type: 'checkbox', checked: x.billable !== false });
  const m = modal([h('h2', {}, x.id ? x.display_name + ' bearbeiten' : 'Neue Fahrerin / neuer Fahrer'),
    h('div', { class: 'form-grid' },
      field('display_name', 'Vorname (so erscheint die Person überall, z. B. «Markus 1»)', 'text', true),
      field('last_name', 'Nachname (nur für die Abrechnung)'),
      field('sort_order', 'Reihenfolge im Plan', 'number'),
      field('note', 'Notiz (keine Telefonnummern oder Adressen)', 'text', true)),
    h('p', { class: 'small muted' }, 'Aus Datenschutzgründen speichert das Tool keine Adressen, Telefonnummern oder E-Mail-Adressen.'),
    h('label', { class: 'check' }, active, 'Aktiv (erscheint in Plänen und bei der Anmeldung)'),
    h('label', { class: 'check', style: { marginTop: '.4rem' } }, billable, 'Wird abgerechnet (CHF pro Fahrt)'),
    h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async e => {
        const p = { id: x.id || null, active: active.checked, billable: billable.checked };
        for (const k of Object.keys(f)) p[k] = f[k].value.trim() || null;
        await busy(e.target, () => rpc('a_save_driver', { p }));
        m.close(); toast('Gespeichert');
        if (!x.id) toast('Gespeichert – jetzt noch «PIN neu» klicken, damit sich die Person anmelden kann');
        viewDrivers();
      } }, 'Speichern'))], { wide: true });
}

// ---------------- Abrechnung ----------------
const chf = n => 'CHF\u00a0' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '’');
async function viewBilling(yearArg) {
  const year = +(yearArg || new Date().getFullYear());
  const body = h('div', {}, loading());
  mount(shell('abrechnung', body));
  let b, runs, settings;
  try { [b, runs, settings] = await Promise.all([rpc('s_billing', { p_year: year }), rpc('s_billings'), rpc('s_settings')]); }
  catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  const rate = +b.rate || 10;
  const N = [1, 2, 3, 4, 6, 12].includes(+settings.billing_months) ? +settings.billing_months : 2;
  const cnt = new Map(b.counts.map(c => [c.d + '|' + c.m, c.n]));
  const rows = b.drivers.filter(x => x.billable && (x.active || b.counts.some(c => c.d === x.id)));
  const others = b.drivers.filter(x => !x.billable && b.counts.some(c => c.d === x.id));
  const tot = (id, ms) => ms.reduce((s, m) => s + (cnt.get(id + '|' + m) || 0), 0);
  const monthSum = m => rows.reduce((s, x) => s + (cnt.get(x.id + '|' + m) || 0), 0);
  const pad = n => String(n).padStart(2, '0');
  const mStart = m => `${year}-${pad(m)}-01`, mEnd = m => iso(new Date(year, m, 0));
  const today = todayIso();
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = i + 1, start = mStart(m), end = mEnd(m);
    return { m, start, end, run: runs.find(r => r.start_date <= end && r.end_date >= start), future: start > today, running: start <= today && end >= today };
  });
  // Vorauswahl: die ältesten noch nicht abgerechneten, abgeschlossenen Monate (so viele wie in den Einstellungen)
  const sel = new Set(months.filter(x => !x.run && x.end < today && monthSum(x.m) > 0).slice(0, N).map(x => x.m));
  const grid = h('div', { class: 'bill-months' });
  const summary = h('div', { class: 'bill-summary' });
  const tableBox = h('div');

  const toggle = x => { if (x.future) return; sel.has(x.m) ? sel.delete(x.m) : sel.add(x.m); draw(); };
  const runsOf = ms => [...new Set(ms.map(m => months[m - 1].run).filter(Boolean))];

  const bill = async btn => {
    const open = [...sel].filter(m => !months[m - 1].run).sort((a, b) => a - b);
    if (!open.length) return;
    // zusammenhängende Monate werden zu einem Zeitraum
    const ranges = [];
    for (const m of open) { const last = ranges[ranges.length - 1]; if (last && last[1] === m - 1) last[1] = m; else ranges.push([m, m]); }
    const total = open.reduce((s, m) => s + monthSum(m), 0);
    const running = open.some(m => months[m - 1].running);
    const label = open.map(m => MONTHS[m - 1]).join(', ');
    if (!await confirmBox(`${label} ${year} abrechnen?`,
      `${total} Fahrten, ${chf(total * rate)}. Die Zahlen werden festgehalten, und diese Monate gelten danach als «Abgerechnet».` +
      (running ? ' Achtung: Der laufende Monat ist noch nicht vorbei.' : ''), 'Abrechnen')) return;
    await busy(btn, async () => { for (const [a, z] of ranges) await rpc('a_bill', { p_start: mStart(a), p_end: mEnd(z) }); });
    toast(`${label} abgerechnet`);
    viewBilling(year);
  };

  const draw = () => {
    fill(grid, months.map(x => {
      const n = monthSum(x.m), on = sel.has(x.m);
      return h('button', { class: 'bm' + (on ? ' on' : '') + (x.run ? ' billed' : '') + (x.future ? ' future' : ''), disabled: x.future,
        'aria-pressed': on ? 'true' : 'false', onclick: () => toggle(x) },
        h('span', { class: 'bm-check' }, on ? icon('check', 14) : null),
        h('b', {}, MONTHS[x.m - 1]),
        h('span', { class: 'bm-n' }, x.future ? '–' : `${n} Fahrten`),
        h('span', { class: 'bm-st' }, x.run ? h('span', {}, icon('checkCircle', 13), ' abgerechnet') : x.running ? 'läuft noch' : x.future ? '' : n ? 'offen' : 'keine Fahrten'));
    }));
    const ms = [...sel].sort((a, b) => a - b);
    const open = ms.filter(m => !months[m - 1].run);
    const total = ms.reduce((s, m) => s + monthSum(m), 0), openTotal = open.reduce((s, m) => s + monthSum(m), 0);
    fill(summary, ms.length
      ? h('div', { class: 'grow' }, h('b', {}, ms.map(m => MONTHS[m - 1].slice(0, 3)).join(', ')),
          h('div', { class: 'small muted' }, `${total} Fahrten · ${chf(total * rate)}` + (open.length < ms.length ? ` · davon schon abgerechnet: ${ms.length - open.length} Monat${ms.length - open.length === 1 ? '' : 'e'}` : '')))
      : h('div', { class: 'grow muted' }, 'Tippe die Monate an, die du abrechnen möchtest.'),
      ms.length ? h('button', { class: 'btn light sm', onclick: () => { sel.clear(); draw(); } }, 'Auswahl leeren') : null,
      isAdmin() ? h('button', { class: 'btn green', disabled: !open.length, onclick: e => bill(e.currentTarget) }, icon('checkCircle', 18),
        open.length ? `${open.length} Monat${open.length === 1 ? '' : 'e'} abrechnen · ${chf(openTotal * rate)}` : 'Abrechnen') : null);
    if (!ms.length) { fill(tableBox); return; }
    const done = runsOf(ms);
    fill(tableBox,
      done.map(r => h('div', { class: 'banner live', style: { marginBottom: '.6rem' } }, icon('checkCircle', 17),
        ` ${fmtDate(r.start_date)} – ${fmtDate(r.end_date)} abgerechnet am ${fmtStamp(r.created_at)}${r.created_by ? ' von ' + r.created_by : ''}: ${r.trips} Fahrten, ${chf(+r.amount)}`,
        +r.changed_after ? h('div', { class: 'small', style: { marginTop: '.35rem', color: 'var(--warn)', fontWeight: 650 } },
          icon('alertTri', 15), ` Danach wurden ${r.changed_after} Einsätze geändert. Die Tabelle zeigt den aktuellen Stand.`) : null,
        isAdmin() ? h('div', { style: { marginTop: '.45rem' } }, h('button', { class: 'btn ghost sm', onclick: async () => {
          if (!await confirmBox('Abrechnung rückgängig machen?', `${fmtDate(r.start_date)} – ${fmtDate(r.end_date)} gilt danach wieder als nicht abgerechnet.`, 'Rückgängig', { danger: true })) return;
          await busy(null, () => rpc('a_unbill', { p_id: r.id })); toast('Rückgängig gemacht'); viewBilling(year);
        } }, icon('undo', 15), 'Rückgängig machen')) : null)),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Fahrer'), ms.map(m => h('th', { class: 'num' }, MONTHS[m - 1].slice(0, 3))), h('th', { class: 'num' }, 'Fahrten'), h('th', { class: 'num' }, 'Vergütung'))),
        h('tbody', {}, rows.map(x => h('tr', {}, h('td', {}, h('b', {}, x.full_name || x.name)),
          ms.map(m => h('td', { class: 'num' }, cnt.get(x.id + '|' + m) || '')),
          h('td', { class: 'num' }, h('b', {}, tot(x.id, ms))), h('td', { class: 'num' }, chf(tot(x.id, ms) * rate))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), ms.map(m => h('td', { class: 'num' }, monthSum(m))),
          h('td', { class: 'num' }, total), h('td', { class: 'num' }, chf(total * rate)))))),
      others.length ? h('p', { class: 'small muted', style: { marginTop: '.8rem' } }, 'Nicht abgerechnet: ', others.map(x => `${x.name} (${tot(x.id, ms)} Fahrten)`).join(', ')) : null);
  };

  const exportXlsx = async () => {
    const ms = [...sel].sort((a, b) => a - b);
    if (!ms.length) return toast('Bitte zuerst Monate auswählen', true);
    await loadXlsx();
    const head = ['Vorname Nachname', ...ms.map(m => MONTHS[m - 1]), 'Fahrten', 'Vergütung CHF'];
    const data = rows.map(x => [x.full_name || x.name, ...ms.map(m => cnt.get(x.id + '|' + m) || 0), tot(x.id, ms), tot(x.id, ms) * rate]);
    const total = ms.reduce((s, m) => s + monthSum(m), 0);
    data.push(['Total', ...ms.map(monthSum), total, total * rate]);
    const done = runsOf(ms);
    const ws = XLSX.utils.aoa_to_sheet([[`Abrechnung Mahlzeitendienst ${ms.map(m => MONTHS[m - 1]).join(', ')} ${year}`],
      [`CHF ${rate} pro Fahrt · ${done.length ? 'abgerechnet am ' + done.map(r => fmtDate(r.created_at)).join(', ') : 'Stand ' + fmtDate(today)}`], [], head, ...data]);
    ws['!cols'] = [{ wch: 26 }, ...ms.map(() => ({ wch: 10 })), { wch: 9 }, { wch: 14 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Abrechnung');
    XLSX.writeFile(wb, `MZD-Abrechnung-${year}-${pad(ms[0])}${ms.length > 1 ? '-' + pad(ms[ms.length - 1]) : ''}.xlsx`);
  };
  const ySel = h('select', { style: { width: 'auto' }, onchange: e => (location.hash = '#/admin/abrechnung/' + e.target.value) },
    [year - 1, year, year + 1].map(y => h('option', { value: y, selected: y === year }, y)));
  draw();
  fill(body,
    h('div', { class: 's-head' }, h('h1', {}, 'Abrechnung'),
      h('div', { class: 'row' }, ySel, h('button', { class: 'btn light', onclick: exportXlsx }, icon('sheet', 18), 'Excel'))),
    h('p', { class: 'muted small' }, `Gezählt werden alle Einsätze «1» · CHF ${rate} pro Fahrt · Bankverbindungen sind bewusst nicht im Tool gespeichert.` +
      (b.published_until ? ` Veröffentlichte Pläne bis ${fmtDate(b.published_until)}.` : '')),
    h('div', { class: 'card' }, h('h2', {}, `Monate ${year}`), grid, summary),
    tableBox);
}

async function loadXlsx() {
  if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
}

// ---------------- Datensicherung ----------------
async function makeBackup(btn) {
  const data = await busy(btn, () => rpc('a_backup'));
  await loadXlsx();
  const wb = XLSX.utils.book_new();
  const drivers = data.drivers;
  const byId = new Map(drivers.map(d => [d.id, d]));
  const cells = new Map(data.entries.map(([date, drv, w, p]) => [date + '|' + drv, { w, p }]));
  const add = (name, rows, cols) => { const ws = XLSX.utils.aoa_to_sheet(rows); if (cols) ws['!cols'] = cols; XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31)); };
  add('Info', [['Datensicherung MZD Einsatzplan'], ['Erstellt', fmtStamp(data.created_at)], [],
    ['Inhalt'], ['Pro Monat ein Blatt mit dem Plan (wie das bisherige Excel).'], ['«Daten» und «Tage» enthalten alle Einträge in Rohform für eine spätere Wiederherstellung.'],
    ['Codes: 1 Einsatz · E Ersatz · F abwesend · K krank · S Tim Studium · WK Tim WK']], [{ wch: 90 }]);
  // Monatsblätter
  const months = new Map();
  for (const d of data.days) { const k = d.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(d); }
  for (const [mk, days] of months) {
    const used = drivers.filter(dr => dr.active || days.some(x => cells.has(x.date + '|' + dr.id)));
    const [y, m] = mk.split('-').map(Number);
    const rows = [[`Einsatzplan ${MONTHS[m - 1]} ${y}`], [], ['Datum', 'Tag', ...used.map(x => x.name), 'Ist', 'Soll', 'Bemerkung']];
    for (const d of days) {
      const dt = new Date(d.date + 'T12:00:00');
      if (d.closed && (!d.note || d.note === 'Wochenende')) continue;
      const codes = used.map(dr => (cells.get(d.date + '|' + dr.id) || {}).p || '');
      rows.push([fmtDate(d.date), WD[dt.getDay()], ...codes, d.closed ? '' : codes.filter(c => c === '1').length, d.closed ? '' : d.required, d.closed ? (d.note || 'kein Dienst') : (d.note || '')]);
    }
    add(`${MONTHS[m - 1].slice(0, 3)} ${y}`, rows, [{ wch: 11 }, { wch: 4 }, ...used.map(() => ({ wch: 8 })), { wch: 5 }, { wch: 5 }, { wch: 16 }]);
  }
  add('Fahrer', [['Vorname', 'Nachname', 'Aktiv', 'Abgerechnet', 'Reihenfolge', 'Notiz', 'ID'],
    ...drivers.map(d => [d.name, d.last_name || '', d.active ? 'ja' : 'nein', d.billable ? 'ja' : 'nein', d.sort_order, d.note || '', d.id])], [{ wch: 16 }, { wch: 16 }, { wch: 6 }, { wch: 11 }, { wch: 11 }, { wch: 36 }, { wch: 38 }]);
  add('Perioden', [['Titel', 'Von', 'Bis', 'Status', 'Version', 'Stand', 'ID'],
    ...data.periods.map(p => [p.title, p.start_date, p.end_date, p.status, p.version, p.changed_at ? fmtStamp(p.changed_at) : '', p.id])]);
  add('Daten', [['Datum', 'Fahrer', 'Wunsch', 'Einsatz', 'Notiz zum Wunsch', 'Fahrer-ID'],
    ...data.entries.map(([date, drv, w, p, n]) => [date, (byId.get(drv) || {}).name || '', w || '', p || '', n || '', drv])]);
  add('Tage', [['Datum', 'Soll', 'Kein Dienst', 'Bemerkung', 'Perioden-ID'], ...data.days.map(d => [d.date, d.required, d.closed ? 'ja' : '', d.note || '', d.period_id])]);
  add('Anfragen', [['Datum', 'Fahrer', 'Art', 'Grund', 'Nachricht', 'Status', 'Antwort', 'Bearbeitet von', 'Bearbeitet am', 'Eingegangen'],
    ...data.requests.map(r => [r.date, r.driver, r.kind, r.reason || '', r.message || '', r.status, r.answer || '', r.handled_by || '', r.handled_at ? fmtStamp(r.handled_at) : '', fmtStamp(r.created_at)])]);
  add('Änderungen', [['Datum', 'Fahrer', 'Vorher', 'Nachher', 'Von', 'Wann'], ...data.log.map(l => [l.date, l.driver, l.old || '', l.new || '', l.by || '', fmtStamp(l.at)])]);
  XLSX.writeFile(wb, `MZD-Sicherung-${todayIso()}.xlsx`);
  toast('Sicherung heruntergeladen');
}

// ---------------- Einstellungen (nur Admin) ----------------
async function viewSettings() {
  const body = h('div', {}, loading());
  mount(shell('einstellungen', body));
  let s, staff;
  try { [s, staff] = await Promise.all([rpc('s_settings'), rpc('a_staff')]); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  const inp = (k, type = 'text') => h('input', { type, value: s[k] ?? '', 'data-k': k });
  const fields = { default_required: inp('default_required', 'number'), rate_per_trip: inp('rate_per_trip', 'number'), event_start: inp('event_start', 'time'), event_end: inp('event_end', 'time'), event_location: inp('event_location'),
    billing_months: h('select', { 'data-k': 'billing_months' }, [1, 2, 3, 4, 6, 12].map(n => h('option', { value: n, selected: +s.billing_months === n || (!s.billing_months && n === 2) }, n === 1 ? 'monatlich' : n === 12 ? 'jährlich' : `alle ${n} Monate`))) };
  const em = h('input', { type: 'email', placeholder: 'vorname.nachname@spitex-abs.ch' });
  const nm = h('input', { type: 'text', placeholder: 'Vorname Nachname' });
  const role = h('select', {}, h('option', { value: 'zentrale' }, 'Zentrale Dienste'), h('option', { value: 'admin' }, 'Admin'));
  const roleTxt = r => r === 'admin' ? 'Admin' : 'Zentrale Dienste';
  fill(body, 
    h('div', { class: 's-head' }, h('h1', {}, 'Einstellungen')),
    h('div', { class: 'card' }, h('h2', {}, 'Darstellung'), h('p', { class: 'small muted' }, 'Gilt für dieses Gerät. «Automatisch» folgt der Einstellung von Handy oder Computer.'), themeControl()),
    h('div', { class: 'card' }, h('h2', {}, 'Datensicherung'),
      h('p', { class: 'small muted' }, 'Lädt alle Pläne, Fahrer (mit Nachnamen), Anfragen und Änderungen als Excel-Datei herunter. Empfohlen: einmal pro Monat, die Datei z. B. in Teams ablegen.'),
      h('button', { class: 'btn', onclick: e => makeBackup(e.currentTarget) }, icon('database', 18), 'Sicherung jetzt herunterladen')),
    h('div', { class: 'card' }, h('h2', {}, 'Allgemein'),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', {}, 'Standard: benötigte Fahrer pro Tag'), fields.default_required, h('span', { class: 'hint' }, 'Gilt für neue Perioden. Einzelne Tage im Plan anpassbar.')),
        h('div', { class: 'field' }, h('label', {}, 'Vergütung pro Fahrt (CHF)'), fields.rate_per_trip),
        h('div', { class: 'field' }, h('label', {}, 'Einsatz Beginn (Kalender)'), fields.event_start),
        h('div', { class: 'field' }, h('label', {}, 'Einsatz Ende (Kalender)'), fields.event_end),
        h('div', { class: 'field full' }, h('label', {}, 'Ort im Kalendereintrag'), fields.event_location),
        h('div', { class: 'field' }, h('label', {}, 'Abrechnung'), fields.billing_months, h('span', { class: 'hint' }, 'So viele Monate sind auf der Abrechnungsseite schon ausgewählt. Du kannst die Auswahl dort jederzeit ändern.'))),
      h('button', { class: 'btn', onclick: async e => {
        await busy(e.target, async () => {
          for (const [k, el] of Object.entries(fields)) {
            const v = el.type === 'number' || k === 'billing_months' ? +el.value : el.value;
            await rpc('a_set_setting', { p_key: k, p_value: v });
          }
        });
        toast('Gespeichert');
      } }, 'Speichern')),
    h('div', { class: 'card' }, h('h2', {}, 'Zugänge Zentrale Dienste & Admin'),
      h('p', { class: 'muted small' }, 'So funktioniert es: 1. Adresse hier eintragen. 2. Die Person öffnet ', h('b', {}, location.origin + location.pathname + '#/admin'), ', wählt «Erstes Mal hier?» und registriert sich mit genau dieser Adresse. Danach hat sie sofort Zugriff. Wer nicht in dieser Liste steht, kommt nicht ins Tool.'),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'E-Mail'), h('th', {}, 'Rolle'), h('th', {}, 'Status'), h('th', {}, ''))),
        h('tbody', {},
          staff.staff.map(x => h('tr', {}, h('td', {}, x.name), h('td', {}, x.email), h('td', {}, roleTxt(x.role)),
            h('td', {}, x.approved ? h('span', { class: 'pill green' }, 'aktiv') : h('span', { class: 'pill amber' }, 'registriert – noch nicht freigeschaltet')),
            h('td', { class: 'nowrap' },
              !x.approved ? h('button', { class: 'btn sm', onclick: async e => { await busy(e.target, () => rpc('a_approve_staff', { p_email: x.email })); toast('Bestätigt'); viewSettings(); } }, 'Bestätigen') : null,
              x.email !== me.email ? h('button', { class: 'btn ghost sm', onclick: () => removeStaff(x.email) }, 'Entfernen') : h('span', { class: 'small muted' }, 'du')))),
          staff.invites.map(x => h('tr', {}, h('td', {}, x.name), h('td', {}, x.email), h('td', {}, roleTxt(x.role)), h('td', {}, h('span', { class: 'pill amber' }, 'noch nicht registriert')),
            h('td', {}, h('button', { class: 'btn ghost sm', onclick: () => removeStaff(x.email) }, 'Entfernen'))))))),
      h('h3', { style: { marginTop: '1.2rem' } }, 'Person freischalten'),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', {}, 'Name'), nm),
        h('div', { class: 'field' }, h('label', {}, 'E-Mail'), em),
        h('div', { class: 'field' }, h('label', {}, 'Rolle'), role)),
      h('button', { class: 'btn', onclick: async e => {
        if (!em.value.includes('@')) return toast('Bitte E-Mail-Adresse eingeben', true);
        await busy(e.target, () => rpc('a_invite', { p_email: em.value, p_name: nm.value, p_role: role.value }));
        toast('Freigeschaltet'); viewSettings();
      } }, 'Freischalten'),
      h('p', { class: 'small muted', style: { marginTop: '.8rem' } }, 'Zentrale Dienste können Perioden eröffnen, Pläne bearbeiten und veröffentlichen, Anfragen bestätigen, PINs zurücksetzen und die Abrechnung ansehen. Nur Admins können Fahrer bearbeiten, Perioden löschen und Zugänge verwalten.')));
  async function removeStaff(email) {
    if (!await confirmBox('Zugang entfernen?', email, 'Entfernen', { danger: true })) return;
    await busy(null, () => rpc('a_remove_staff', { p_email: email })); viewSettings();
  }
}

// ---------------- Druck (für Admin) ----------------
export async function staffPrintData(periodId) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  try {
    const data = await rpc('s_period', { p_period: periodId });
    return {
      period: data.period, days: data.days, drivers: data.drivers,
      cells: new Map(data.cells.filter(c => c.p).map(c => [key(c.t, c.d), { p: c.p }])),
    };
  } catch { return null; }
}

// ---------------- Nachrichten ----------------
async function viewMessages(sel) {
  const body = h('div', {}, loading());
  mount(shell('nachrichten', body));
  let t;
  try { [t] = await Promise.all([rpc('s_threads'), staffAvatars()]); } catch (e) { fill(body, h('div', { class: 'banner warn' }, errText(e))); return; }
  const narrow = window.innerWidth < 900;
  const listEl = h('div', { class: 'thread-list card' },
    h('a', { class: 'thread' + (sel === 'alle' ? ' on' : ''), href: '#/admin/nachrichten/alle' },
      h('span', { class: 'avatar all' }, icon('megaphone', 18)),
      h('div', { class: 'grow' }, h('b', {}, 'Mitteilung an alle'), h('div', { class: 'small muted t-last' }, t.broadcasts[0] ? t.broadcasts[0].body : 'An alle Fahrerinnen und Fahrer schreiben'))),
    t.threads.map(x => h('a', { class: 'thread' + (sel === x.driver_id ? ' on' : '') + (x.active ? '' : ' inactive'), href: '#/admin/nachrichten/' + x.driver_id },
      avatar(x.driver_id, x.name),
      h('div', { class: 'grow' }, h('div', { class: 'row between' }, h('b', {}, x.name), x.last_at ? h('span', { class: 'small muted' }, fmtShortStamp(x.last_at)) : null),
        h('div', { class: 'small muted t-last' }, x.last_body ? (x.last_from_staff ? 'Du: ' : '') + x.last_body : 'Noch keine Nachrichten')),
      +x.unread ? h('span', { class: 'badge' }, x.unread) : null)));
  const pane = h('div', { class: 'thread-pane card' });
  if (!sel) {
    if (narrow) { fill(body, h('div', { class: 's-head' }, h('h1', {}, 'Nachrichten')), listEl, pushCard('staff')); return; }
    fill(pane, h('div', { class: 'empty' }, icon('chats', 40, 'big-ic'), h('div', {}, 'Links eine Person wählen oder eine Mitteilung an alle schreiben.')));
  }
  fill(body, h('div', { class: 's-head' }, h('h1', {}, 'Nachrichten')),
    h('div', { class: 'msg-layout' + (narrow ? ' single' : '') }, narrow ? null : h('div', {}, listEl, pushCard('staff')), pane));
  if (!sel) return;

  const isAll = sel === 'alle';
  const list = h('div', { class: 'chat-list' }, loading());
  const input = h('textarea', { rows: 2, maxlength: 2000, placeholder: isAll ? 'Mitteilung an alle Fahrerinnen und Fahrer …' : 'Nachricht schreiben …' });
  const send = h('button', { class: 'btn' + (isAll ? ' green' : '') }, icon('send', 18), isAll ? 'An alle senden' : 'Senden');
  const head = h('div', { class: 'thread-head' });
  fill(pane, head, list, h('div', { class: 'chat-input' }, input, send));
  let lastLen = -1;
  const load = async (force) => {
    try {
      if (isAll) {
        const r = await rpc('s_threads');
        fill(head, narrow ? h('a', { href: '#/admin/nachrichten', class: 'btn ghost sm' }, icon('chevronLeft', 16), 'Alle Gespräche') : null,
          h('h2', {}, icon('megaphone', 20), ' Mitteilung an alle'),
          h('p', { class: 'small muted' }, 'Erscheint bei allen Fahrerinnen und Fahrern unter «Nachrichten» und als Hinweis auf der Startseite.'));
        const msgs = r.broadcasts.slice().reverse().map(b => ({ ...b, mine: true, all: true }));
        if (msgs.length === lastLen && !force) return; lastLen = msgs.length;
        fill(list, msgs.length ? renderBubbles(msgs) : h('p', { class: 'empty' }, 'Noch keine Mitteilungen.'));
      } else {
        const r = await rpc('s_thread', { p_driver: sel });
        fill(head, narrow ? h('a', { href: '#/admin/nachrichten', class: 'btn ghost sm' }, icon('chevronLeft', 16), 'Alle Gespräche') : null,
          h('h2', {}, r.driver.name),
          h('p', { class: 'small muted' }, r.driver.seen_at ? `Hat Nachrichten zuletzt gelesen am ${fmtStamp(r.driver.seen_at)}` : 'Hat die Nachrichten noch nie geöffnet.'));
        if (r.messages.length === lastLen && !force) return; lastLen = r.messages.length;
        fill(list, r.messages.length ? renderBubbles(r.messages) : h('p', { class: 'empty' }, 'Noch keine Nachrichten.'));
      }
      list.scrollTop = list.scrollHeight;
    } catch (e) { fill(list, h('div', { class: 'banner warn' }, errText(e))); }
  };
  send.onclick = async () => {
    if (!input.value.trim()) return;
    if (isAll && !await confirmBox('Mitteilung an alle senden?', 'Alle Fahrerinnen und Fahrer sehen diese Nachricht.', 'Senden')) return;
    await busy(send, () => rpc('s_send_message', { p_driver: isAll ? null : sel, p_body: input.value }));
    input.value = ''; toast('Gesendet'); load(true);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send.click(); });
  await load(true);
  threadTimer = setInterval(() => { if (location.hash.startsWith('#/admin/nachrichten')) load(false); else clearInterval(threadTimer); }, 20000);
}
function fmtShortStamp(ts) {
  const x = new Date(ts);
  return iso(x) === todayIso() ? `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` : `${x.getDate()}.${x.getMonth() + 1}.`;
}

function backupCard(last) {
  const days = last ? Math.floor((Date.now() - new Date(last)) / 86400000) : null;
  const due = days === null || days > 31;
  return h('div', { class: 'card' + (due ? ' alert' : '') },
    h('div', { class: 'kicker' }, 'Datensicherung'),
    h('div', { class: 'stat', style: { fontSize: '1.4rem', color: due ? 'var(--amber)' : 'var(--c1)' } }, last ? fmtDate(last) : 'noch nie'),
    h('div', { class: 'small muted', style: { marginBottom: '.5rem' } }, due ? 'Bitte eine Sicherung herunterladen (monatlich empfohlen).' : days === 0 ? 'heute' : days === 1 ? 'gestern' : `vor ${days} Tagen`),
    h('button', { class: 'btn sm' + (due ? '' : ' light'), onclick: async e => { await makeBackup(e.currentTarget); viewDashboard(); } }, icon('database', 16), 'Sicherung herunterladen'));
}

// ---------------- Ferien (Büro) ----------------
async function absenceModal(x) {
  const listBox = h('div', {}, loading());
  const from = h('input', { type: 'date', min: todayIso() }), to = h('input', { type: 'date', min: todayIso() }), note = h('input', { type: 'text', placeholder: 'z. B. Ferien Tessin (freiwillig)' });
  from.onchange = () => { to.min = from.value; if (!to.value || to.value < from.value) to.value = from.value; };
  const load = async () => {
    const list = await rpc('s_absences', { p_driver: x.id });
    fill(listBox, list.length ? h('ul', { class: 'list' }, list.map(a => h('li', {},
      h('div', { class: 'grow' }, h('b', {}, `${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}`), h('div', { class: 'small muted' }, [a.note, a.created_by ? 'eingetragen von ' + a.created_by : null].filter(Boolean).join(' · '))),
      h('button', { class: 'btn ghost sm', onclick: async e => {
        if (!await confirmBox('Ferien löschen?', 'Die Tage werden in den Plänen wieder freigegeben (aus F wird leer).', 'Löschen', { danger: true })) return;
        await busy(e.target, () => rpc('s_delete_absence', { p_id: a.id })); toast('Gelöscht'); load();
      } }, 'Löschen'))))
      : h('p', { class: 'muted small' }, 'Keine Ferien eingetragen.'));
  };
  const m = modal([
    h('h2', {}, `Ferien von ${x.display_name}`),
    listBox,
    h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '1rem 0' } }),
    h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', {}, 'Von'), from), h('div', { class: 'field grow' }, h('label', {}, 'Bis'), to)),
    h('div', { class: 'field' }, h('label', {}, 'Notiz'), note),
    h('p', { class: 'small muted' }, 'Die Tage werden in allen Plänen auf F gesetzt, auch in Perioden, die erst später eröffnet werden. Ist die Person in einem veröffentlichten Plan schon eingeteilt, entsteht dafür eine Anfrage, damit du Ersatz suchen kannst.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Schliessen'),
      h('button', { class: 'btn primary', onclick: async e => {
        if (!from.value) return toast('Bitte Datum wählen', true);
        const r = await busy(e.target, () => rpc('s_add_absence', { p_driver: x.id, p_start: from.value, p_end: to.value || from.value, p_note: note.value }));
        toast(r.conflicts ? `Eingetragen – ${r.conflicts} Einsätze brauchen Ersatz (siehe Anfragen)` : 'Ferien eingetragen');
        from.value = to.value = note.value = ''; load();
      } }, 'Ferien eintragen')),
  ]);
  load();
}

// ---------------- Erinnerung an die Umfrage ----------------
async function remindModal(p, btn) {
  const list = await busy(btn, () => rpc('s_missing', { p_period: p.id }));
  const withPush = list.filter(x => x.push), without = list.filter(x => !x.push);
  const m = modal([
    h('h2', {}, 'Erinnerung senden'),
    h('p', {}, `${list.length} Personen haben für «${p.title}» noch nichts eingetragen.`),
    withPush.length ? h('p', { class: 'small' }, h('b', {}, 'Bekommen eine Push-Nachricht: '), withPush.map(x => x.name + (x.reminded_at ? ` (zuletzt ${fmtDate(x.reminded_at)})` : '')).join(', ')) : null,
    without.length ? h('div', { class: 'banner warn small' }, h('b', {}, 'Ohne Push-Nachrichten: '), without.map(x => x.name).join(', '), h('div', {}, 'Diese Personen bitte anrufen oder ihnen unter «Nachrichten» schreiben.')) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      withPush.length ? h('button', { class: 'btn primary', onclick: async e => {
        const r = await busy(e.target, () => rpc('s_remind', { p_period: p.id }));
        m.close(); toast(`Erinnerung an ${r.with_push} Person${r.with_push === 1 ? '' : 'en'} gesendet`);
      } }, icon('bell', 16), 'Jetzt senden') : null),
  ]);
}

// ---------------- Monate veröffentlichen ----------------
function publishModal(p, months, body) {
  const keys = [...months.keys()];
  const sel = new Set(p.status === 'planung' ? keys : [keys[0]]);
  const box = h('div', { class: 'pub-months' });
  const info = h('p', { class: 'small muted' });
  const go = h('button', { class: 'btn green' });
  const contiguousEdge = () => {
    const idx = keys.map((k, i) => sel.has(k) ? i : -1).filter(i => i >= 0);
    if (!idx.length) return false;
    const ok = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
    return ok && (idx[0] === 0 || idx[idx.length - 1] === keys.length - 1);
  };
  const draw = () => {
    fill(box, keys.map(k => {
      const ds = months.get(k).filter(x => !x.closed);
      const fahrten = ds.reduce((n, x) => n + istCount(st.cells, x.date, st.data.drivers), 0);
      const soll = ds.reduce((n, x) => n + x.required, 0);
      return h('button', { class: 'bm' + (sel.has(k) ? ' on' : ''), onclick: () => { sel.has(k) ? sel.delete(k) : sel.add(k); draw(); } },
        h('span', { class: 'bm-check' }, sel.has(k) ? icon('check', 14) : null),
        h('b', {}, MONTHS[+k.slice(5) - 1] + ' ' + k.slice(0, 4)),
        h('span', { class: 'bm-n' }, `${fahrten} von ${soll} Einsätzen besetzt`),
        h('span', { class: 'bm-st' }, fahrten < soll ? `${soll - fahrten} fehlen noch` : 'vollständig'));
    }));
    const all = sel.size === keys.length, ok = contiguousEdge();
    go.disabled = !ok;
    info.textContent = !sel.size ? 'Bitte mindestens einen Monat wählen.'
      : !ok ? 'Bitte Monate am Anfang oder am Ende der Periode wählen, die direkt aufeinander folgen.'
      : all ? 'Der ganze Plan wird veröffentlicht und ist sofort für alle Fahrer:innen sichtbar.'
      : `Die gewählten Monate werden als eigene Periode veröffentlicht und sind sofort für alle sichtbar. Der Rest bleibt, wie er ist${p.status === 'offen' ? ' – die Umfrage läuft dort weiter' : ''}.`;
    go.replaceChildren(icon('send', 17), document.createTextNode(all ? ' Ganzen Plan veröffentlichen' : ` ${[...sel].sort().map(k => MONTHS[+k.slice(5) - 1]).join(', ')} veröffentlichen`));
  };
  const m = modal([
    h('h2', {}, 'Welche Monate veröffentlichen?'),
    box, info,
    h('div', { class: 'actions' }, h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'), go),
  ]);
  go.onclick = async () => {
    const newId = await busy(go, () => rpc('s_publish_months', { p_period: p.id, p_months: [...sel] }));
    m.close(); toast('Veröffentlicht');
    if (newId === p.id) { await loadPeriod(p.id); st.mode = 'plan'; drawPeriod(body); }
    else location.hash = '#/admin/periode/' + newId;
  };
  draw();
}
