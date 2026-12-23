// Ansichten für die freiwilligen Fahrerinnen und Fahrer
import { h, fill, mount, toast, errText, modal, confirmBox, busy, d, iso, todayIso, addDays, fmtShort, fmtLong, fmtFull, fmtDate,
  fmtDay, fmtStamp, relDay, weekNo, initials, WD, WD_LONG, MONTHS, legend, store, brand } from './ui.js';
import { rpc, driver } from './api.js';
import { buildIcs, downloadIcs } from './ics.js';
import { planTable, key, monthsOf } from './plan-table.js';
import { installHint, installNow, isStandalone } from './install.js';
import { icon } from './icons.js';
import { pushCard, pushHint } from './push.js';
import { themeControl } from './theme.js';
import { loadAvatars, avatar, avatarsNow, pickImage, setOwnAvatar } from './avatar.js';
const myAvatars = (force) => loadAvatars(() => driver.call('d_avatars'), force);


function shell(active, ...content) {
  const wide = content[0] === 'wide'; if (wide) content = content.slice(1);
  const tab = (href, ico, label, id, badge) => h('a', { href, class: active === id ? 'on' : null }, h('span', { class: 'ico', 'aria-hidden': 'true' }, ico,
    badge ? h('span', { class: 'tab-badge' }, badge) : null), label);
  return h('div', {},
    h('div', { class: 'd-shell' + (wide ? ' wide' : '') }, h('div', { class: 'd-top' }, brand('', '#/home')), ...content),
    h('nav', { class: 'tabbar', 'aria-label': 'Navigation' },
      tab('#/home', icon('car', 22), 'Einsätze', 'home'),
      tab('#/plan', icon('calendar', 22), 'Einsatzplan', 'plan'),
      tab('#/nachrichten', icon('chat', 22), 'Nachrichten', 'chat', unreadMsg || null),
      tab('#/konto', icon('settings', 22), 'Konto', 'konto')));
}

let unreadMsg = 0;

// ---------------- Anmeldung ----------------
export async function viewNames() {
  if (driver.token) { location.hash = '#/home'; return; }
  const box = h('div', { class: 'names' }, h('p', { class: 'muted' }, 'Namen werden geladen …'));
  mount(h('div', { class: 'd-shell' },
    h('div', { class: 'd-top', style: { paddingTop: '1.6rem' } }, brand('lg')),
    h('h1', { class: 'd-hello', style: { marginTop: '1.4rem' } }, 'Einsatzplan'),
    h('p', { class: 'muted' }, 'Bitte tippe auf deinen Namen.'),
    box,
    isStandalone() ? null : h('a', { class: 'card install-hint', href: '#/app', style: { display: 'flex', gap: '.8rem', alignItems: 'center', textDecoration: 'none', color: 'inherit', marginTop: '1.4rem' } },
      h('img', { src: 'img/icon-180.png', alt: '', class: 'hint-icon' }),
      h('div', { class: 'grow' }, h('b', {}, 'Als App auf den Home-Bildschirm'), h('div', { class: 'small muted' }, 'Anleitung für iPhone, iPad und Android'))),
    h('p', { class: 'small muted', style: { marginTop: '2rem', textAlign: 'center' } },
      h('a', { href: '#/admin' }, 'Zentrale Dienste & Admin'))));
  try {
    const names = await rpc('d_names');
    fill(box, ...names.map(n => h('button', { class: 'name-tile', onclick: () => (location.hash = '#/pin/' + n.id) },
      h('span', { class: 'avatar' }, initials(n.display_name)), n.display_name)));
    store('mzd_names', JSON.stringify(names));
  } catch (e) {
    fill(box, h('div', { class: 'card alert' }, errText(e)));
  }
}

export function viewPin(id) {
  let names = []; try { names = JSON.parse(store('mzd_names') || '[]'); } catch { }
  const who = names.find(n => n.id === id);
  let pin = '';
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const err = h('div', { class: 'pin-error', role: 'alert' });
  const box = h('div', { class: 'pin-box' });
  const draw = () => { fill(dots, ...[0, 1, 2, 3].map(i => h('span', { class: i < pin.length ? 'f' : '' }))); };
  const submit = async () => {
    try {
      const s = await rpc('d_login', { p_driver: id, p_pin: pin });
      driver.set(s);
      location.hash = '#/home';
    } catch (e) {
      err.textContent = errText(e); pin = ''; draw();
      box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
    }
  };
  const press = k => {
    err.textContent = '';
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length === 4) setTimeout(submit, 120);
  };
  const pad = h('div', { class: 'pin-pad' },
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => h('button', { onclick: () => press(n), 'aria-label': n }, n)),
    h('button', { class: 'fn', onclick: () => (location.hash = '#/') }, 'Zurück'),
    h('button', { onclick: () => press('0') }, '0'),
    h('button', { class: 'fn', onclick: () => press('⌫'), 'aria-label': 'Löschen' }, icon('backspace', 28)));
  const hidden = h('input', { type: 'tel', inputmode: 'numeric', autocomplete: 'one-time-code', style: { position: 'absolute', opacity: 0, width: '1px', height: '1px' },
    oninput: e => { const v = e.target.value.replace(/\D/g, ''); e.target.value = ''; for (const c of v) press(c); } });
  document.onkeydown = e => {
    if (!location.hash.startsWith('#/pin/')) { document.onkeydown = null; return; }
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫');
  };
  draw();
  box.append(
    h('div', { class: 'avatar', style: { width: '64px', height: '64px', margin: '1rem auto .6rem', fontSize: '1.3rem' } }, initials(who ? who.display_name : '?')),
    h('h1', {}, who ? who.display_name : 'Anmelden'),
    h('p', { class: 'muted' }, 'Bitte gib deinen 4-stelligen PIN ein.'),
    dots, err, pad, hidden,
    h('p', { class: 'small muted', style: { marginTop: '1.4rem' } }, 'PIN vergessen? Bitte bei Tim melden (076 366 01 61).'));
  mount(h('div', { class: 'd-shell' }, h('div', { class: 'd-top' }, brand()), box));
}

// ---------------- Einsätze (Startseite) ----------------
let homeCache = null;

// Liste mit «Alle anzeigen», wenn sie länger als n ist
function moreList(items, n, label) {
  const ul = h('ul', { class: 'list' }, items.map((li, i) => { if (i >= n) li.classList.add('more', 'hidden'); return li; }));
  if (items.length <= n) return ul;
  const btn = h('button', { class: 'btn ghost sm more-btn', onclick: () => {
    const open = btn.dataset.open === '1';
    ul.querySelectorAll('li.more').forEach(li => li.classList.toggle('hidden', open));
    btn.dataset.open = open ? '' : '1';
    btn.textContent = open ? `${label} (${items.length})` : 'Weniger anzeigen';
  } }, `${label} (${items.length})`);
  return h('div', {}, ul, btn);
}
const secTitle = (ico, text, extra) => h('div', { class: 'sec-title' }, icon(ico, 18), h('span', {}, text), extra || null);

export async function viewHome() {
  if (!driver.token) { location.hash = '#/'; return; }
  const body = h('div', {}, h('p', { class: 'muted' }, 'Wird geladen …'));
  const hello = () => h('h1', { class: 'd-hello' + (avatarsNow()[driver.id] ? ' with-av' : '') }, avatarsNow()[driver.id] ? avatar(driver.id, driver.name, 'avatar me-av') : null, `Hallo ${driver.name || ''}`);
  mount(shell('home', hello(), body));
  let data, extra;
  try { [data, extra] = await Promise.all([driver.call('d_home'), driver.call('d_home_extra'), myAvatars()]); homeCache = data; }
  catch (e) { fill(body, h('div', { class: 'card alert' }, errText(e))); return; }
  if (unreadMsg !== extra.unread || avatarsNow()[driver.id]) { unreadMsg = extra.unread; mount(shell('home', hello(), body)); }

  const settings = unwrapSettings(data.settings);
  const next = data.next;
  const left = [], right = [];
  const helpCount = extra.swaps.filter(w => !w.mine).length + extra.open_days.filter(o => !o.requested).length;
  const unseen = extra.changes.filter(c => c.unseen).length;
  const jump = id => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // --- Kennzahlen
  const stats = h('div', { class: 'home-stats' },
    h('button', { class: 'hs', onclick: jump('sec-einsaetze') }, h('b', {}, next.length), h('span', {}, next.length === 1 ? 'Einsatz geplant' : 'Einsätze geplant')),
    h('button', { class: 'hs' + (helpCount ? ' warn' : ''), onclick: jump('sec-aushelfen'), disabled: !helpCount }, h('b', {}, helpCount), h('span', {}, 'Hilfe gesucht')),
    h('div', { class: 'hs' }, h('b', {}, data.year_count), h('span', {}, `Fahrten ${data.today.slice(0, 4)}`)));

  // --- Für dich: alles, was etwas von dir will
  const todo = [];
  if (extra.unread) todo.push(h('a', { class: 'todo', href: '#/nachrichten' }, h('span', { class: 'todo-ic blue' }, icon('chat', 18)),
    h('div', { class: 'grow' }, h('b', {}, extra.unread === 1 ? '1 neue Nachricht' : `${extra.unread} neue Nachrichten`), h('div', { class: 'small muted' }, 'vom Mahlzeitendienst')), icon('chevronRight', 18)));
  for (const p of data.open_periods) {
    todo.push(h('a', { class: 'todo', href: '#/umfrage/' + p.id },
      h('span', { class: 'todo-ic ' + (p.submitted_at ? 'green' : 'amber') }, icon(p.submitted_at ? 'checkCircle' : 'pencil', 18)),
      h('div', { class: 'grow' }, h('b', {}, p.submitted_at ? `${p.title}: eingetragen` : `${p.title}: bitte eintragen`),
        h('div', { class: 'small muted' }, p.submitted_at ? `Ändern möglich${p.deadline ? ' bis ' + fmtDate(p.deadline) : ''}` : (p.deadline ? 'Bis ' + fmtLong(p.deadline) : 'Wann kannst du fahren?'))),
      icon('chevronRight', 18)));
  }
  if (unseen) todo.push(h('button', { class: 'todo', onclick: jump('sec-aenderungen') }, h('span', { class: 'todo-ic amber' }, icon('history', 18)),
    h('div', { class: 'grow' }, h('b', {}, unseen === 1 ? '1 Änderung an deinen Einsätzen' : `${unseen} Änderungen an deinen Einsätzen`), h('div', { class: 'small muted' }, 'Bitte kurz anschauen')), icon('chevronRight', 18)));
  const openReqs = data.requests.filter(r => r.status === 'offen');
  if (openReqs.length) todo.push(h('button', { class: 'todo', onclick: jump('sec-meldungen') }, h('span', { class: 'todo-ic blue' }, icon('inbox', 18)),
    h('div', { class: 'grow' }, h('b', {}, openReqs.length === 1 ? '1 Meldung wartet aufs Büro' : `${openReqs.length} Meldungen warten aufs Büro`), h('div', { class: 'small muted' }, 'Du bekommst Bescheid')), icon('chevronRight', 18)));
  if (todo.length) left.push(h('div', { class: 'card todo-card' }, h('h2', {}, 'Für dich'), h('div', { class: 'todo-list' }, todo)));

  // --- Deine Einsätze
  left.push(secTitle('car', 'Deine Einsätze'));
  const einsatzBox = h('div', { id: 'sec-einsaetze' });
  if (next.length) {
    const n = next[0];
    const rel = relDay(n.date);
    einsatzBox.append(h('div', { class: 'card hero' },
      h('div', { class: 'kicker' }, 'Nächster Einsatz' + (rel ? ' · ' + rel : '')),
      h('div', { class: 'big-date' }, fmtLong(n.date)),
      h('div', {}, `${settings.event_start}–${settings.event_end} Uhr`),
      n.others.length ? h('p', { class: 'muted', style: { marginTop: '.4rem' } }, 'Mit: ' + n.others.join(', ')) : null,
      h('div', { class: 'row', style: { marginTop: '.8rem' } },
        h('button', { class: 'btn on-dark', onclick: () => icsFor([n], settings) }, icon('calendarAdd', 18), 'In den Kalender'),
        hasOpenReq(data, n.date) ? reqPill(data, extra, n.date) :
          h('button', { class: 'btn on-dark outline', onclick: () => askCancel(n.date) }, 'Ich kann nicht'))));
  } else {
    einsatzBox.append(h('div', { class: 'card' }, h('h2', {}, 'Keine Einsätze geplant'),
      h('p', { class: 'muted' }, 'Sobald ein neuer Plan veröffentlicht ist, siehst du hier deine Einsätze.')));
  }
  if (next.length > 1 || data.ersatz.length) {
    const items = next.slice(1).map(n => h('li', {},
      h('div', { class: 'date-badge' }, h('span', {}, WD[d(n.date).getDay()]), h('b', {}, d(n.date).getDate() + '.'), h('span', {}, MONTHS[d(n.date).getMonth()].slice(0, 3))),
      h('div', { class: 'grow' }, h('b', {}, fmtLong(n.date)), n.others.length ? h('div', { class: 'small muted' }, 'Mit ' + n.others.join(', ')) : null),
      hasOpenReq(data, n.date) ? reqPill(data, extra, n.date) :
        h('button', { class: 'btn ghost sm', onclick: () => askCancel(n.date), 'aria-label': 'Abmelden für ' + fmtLong(n.date) }, 'Kann nicht')));
    einsatzBox.append(h('div', { class: 'card' },
      next.length > 1 ? h('h2', {}, 'Danach') : null,
      next.length > 1 ? moreList(items, 4, 'Alle anzeigen') : null,
      data.ersatz.length ? h('div', { class: 'ersatz-row' }, h('div', { class: 'small' }, h('b', {}, 'Als Ersatz eingeteilt'), h('span', { class: 'muted' }, ' – das Büro meldet sich, falls es dich braucht')),
        h('div', { class: 'chips' }, data.ersatz.map(x => h('span', { class: 'pill blue' }, fmtShort(x))))) : null,
      next.length ? h('button', { class: 'btn light block', style: { marginTop: '.8rem' }, onclick: () => icsFor(next, settings) }, icon('calendarAdd', 18), 'Alle Einsätze in den Kalender') : null));
  }
  left.push(einsatzBox);

  // --- Änderungen
  if (extra.changes.length) {
    left.push(secTitle('history', 'Änderungen', unseen ? h('span', { class: 'pill amber' }, `${unseen} neu`) : null));
    left.push(h('div', { class: 'card', id: 'sec-aenderungen' },
      moreList(extra.changes.map(c => {
        const t = changeText(c.old, c.new);
        return h('li', {},
          h('span', { class: 'chg-ic ' + t.cls }, icon(t.icon, 18)),
          h('div', { class: 'grow' }, h('b', {}, fmtLong(c.date)), h('div', { class: 'small' }, t.text),
            h('div', { class: 'small muted' }, `geändert am ${fmtStamp(c.at)}`)),
          c.unseen ? h('span', { class: 'pill amber' }, 'neu') : null);
      }), 3, 'Alle Änderungen')));
    if (unseen) driver.call('d_seen_changes').catch(() => {});
  }

  // --- Aushelfen: Tausch und offene Tage in einer Karte
  if (extra.swaps.length || extra.open_days.length) {
    right.push(secTitle('handshake', 'Aushelfen', helpCount ? h('span', { class: 'pill red' }, helpCount) : null));
    const swapItems = extra.swaps.map(w => h('li', {},
      h('span', { class: 'chg-ic swap-ic' }, icon('swap', 18)),
      h('div', { class: 'grow' }, h('b', {}, fmtLong(w.date)), h('div', { class: 'small' }, `${w.from} gibt ab`, w.message ? h('span', { class: 'muted' }, ` · «${w.message}»`) : null)),
      w.mine ? h('div', { class: 'col-end' }, h('span', { class: 'pill amber' }, 'wartet aufs Büro'),
          h('button', { class: 'btn ghost sm', onclick: async e => {
            if (!await confirmBox('Doch nicht übernehmen?', `Der Einsatz am ${fmtShort(w.date)} wird wieder für andere frei.`, 'Doch nicht')) return;
            await busy(e.target, () => driver.call('d_untake_swap', { p_id: w.id })); viewHome(); } }, 'Doch nicht'))
        : h('button', { class: 'btn sm green', onclick: async e => {
            if (!await confirmBox(`Einsatz am ${fmtShort(w.date)} übernehmen?`, `Du fährst dann für ${w.from}. Sobald das Büro bestätigt, siehst du den Einsatz bei deinen Einsätzen.`, 'Ich übernehme')) return;
            await busy(e.target, () => driver.call('d_take_swap', { p_id: w.id })); toast('Danke! Das Büro bestätigt den Tausch.'); viewHome(); } },
          icon('handshake', 16), 'Übernehmen')));
    const dayItems = extra.open_days.map(o => h('li', {},
      h('span', { class: 'chg-ic open-ic' }, icon('userPlus', 18)),
      h('div', { class: 'grow' }, h('b', {}, fmtLong(o.date)),
        h('div', { class: 'small' }, h('span', { class: 'count-low' }, `fehlt ${o.required - o.ist}`), ` · ${o.ist} von ${o.required}`,
          o.my_plan === 'E' ? ' · du bist Ersatz' : o.my_plan === 'F' ? ' · du bist abwesend eingetragen' : '')),
      o.requested ? h('span', { class: 'pill amber' }, 'gemeldet')
        : h('button', { class: 'btn sm green', onclick: () => requestModal(o.date, 'zusatz') }, icon('plus', 16), 'Ich kann')));
    right.push(h('div', { class: 'card help-card', id: 'sec-aushelfen' },
      extra.swaps.length ? h('div', { class: 'help-part' }, h('h3', {}, 'Einsätze zum Übernehmen'),
        h('p', { class: 'small muted' }, 'Andere geben diese Einsätze ab. Das Büro bestätigt den Tausch.'), moreList(swapItems, 3, 'Alle anzeigen')) : null,
      extra.open_days.length ? h('div', { class: 'help-part' }, h('h3', {}, 'Hier fehlt noch jemand'),
        h('p', { class: 'small muted' }, 'An diesen Tagen sind zu wenige eingeteilt.'), moreList(dayItems, 3, 'Alle Tage')) : null));
  }

  // --- Meine Meldungen
  if (data.requests.length) {
    const st = { offen: ['amber', 'offen'], angenommen: ['green', 'bestätigt'], abgelehnt: ['red', 'abgelehnt'], zurueckgezogen: ['', 'zurückgezogen'] };
    right.push(secTitle('inbox', 'Meine Meldungen'));
    right.push(h('div', { class: 'card', id: 'sec-meldungen' },
      moreList(data.requests.map(r => h('li', {},
        h('div', { class: 'grow' },
          h('div', {}, h('b', {}, fmtShort(r.date)), ' · ', r.kind === 'tausch' ? 'Einsatz abgegeben' : r.kind === 'abmelden' ? (r.message && r.message.startsWith('Ferien (automatisch') ? 'Ferien' : 'Ich kann nicht') : 'Ich kann zusätzlich fahren'),
          r.kind === 'tausch' ? h('div', { class: 'small' }, extra.takers[r.id] ? `${extra.takers[r.id]} übernimmt` : r.status === 'offen' ? 'noch niemand hat übernommen' : '') : null,
          r.answer ? h('div', { class: 'small muted' }, 'Antwort: ' + r.answer) : null),
        h('span', { class: 'pill ' + st[r.status][0] }, st[r.status][1]),
        r.status === 'offen' ? h('button', { class: 'btn ghost sm', onclick: async e => {
          if (!await confirmBox('Meldung zurückziehen?', null, 'Zurückziehen')) return;
          await busy(e.target, () => driver.call('d_cancel_request', { p_id: r.id })); viewHome();
        } }, 'Zurückziehen') : null)), 3, 'Alle Meldungen')));
  }

  // --- Ferien
  right.push(secTitle('palm', 'Ferien'));
  right.push(absenceCard(extra.absences));

  // --- Hinweise (App installieren, Push)
  const hint = installHint();
  const pHint = hint ? null : await pushHint().catch(() => null);
  if (hint || pHint) left.splice(todo.length ? 1 : 0, 0, hint || pHint);

  fill(body, stats, h('div', { class: 'home-grid' }, h('div', { class: 'col' }, left), h('div', { class: 'col' }, right)));
}

function unwrapSettings(s) {
  const out = { event_start: '11:00', event_end: '13:00', event_location: 'Mahlzeitendienst Binningen' };
  for (const k of Object.keys(s || {})) if (s[k] !== null && s[k] !== undefined) out[k] = s[k];
  return out;
}
function hasOpenReq(data, date) { return data.requests.some(r => r.date === date && r.status === 'offen'); }
function reqPill(data, extra, date) {
  const r = data.requests.find(x => x.date === date && x.status === 'offen');
  if (r && r.kind === 'tausch') return h('span', { class: 'pill blue' }, extra.takers[r.id] ? `${extra.takers[r.id]} übernimmt` : 'abgegeben');
  return h('span', { class: 'pill amber' }, 'Anfrage offen');
}

// ---------------- Ferien ----------------
function absenceCard(list) {
  return h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('h2', {}, list.length ? 'Eingetragen' : 'Länger weg?'), h('button', { class: 'btn sm light', onclick: absenceModal }, icon('plus', 15), 'Ferien eintragen')),
    list.length ? h('ul', { class: 'list' }, list.map(a => h('li', {},
      h('span', { class: 'chg-ic', style: { background: 'var(--cF-bg)', color: 'var(--cF)' } }, icon('palm', 17)),
      h('div', { class: 'grow' }, h('b', {}, `${fmtDay(a.start_date)} – ${fmtDate(a.end_date)}`), a.note ? h('div', { class: 'small muted' }, a.note) : null),
      h('button', { class: 'btn ghost sm', onclick: async e => {
        if (!await confirmBox('Ferien löschen?', 'Die Tage werden wieder freigegeben. Einsätze, die du deswegen abgegeben hast, musst du aber neu mit dem Büro abmachen.', 'Löschen', { danger: true })) return;
        await busy(e.target, () => driver.call('d_delete_absence', { p_id: a.id })); toast('Gelöscht'); viewHome();
      } }, 'Löschen'))))
      : h('p', { class: 'small muted', style: { margin: 0 } }, 'Trag deine Ferien hier ein, auch für Monate, die noch nicht geplant sind. An diesen Tagen wirst du nicht eingeteilt.'));
}

function absenceModal() {
  const t = todayIso();
  const from = h('input', { type: 'date', min: t }), to = h('input', { type: 'date', min: t });
  const note = h('input', { type: 'text', placeholder: 'z. B. Ferien im Tessin (freiwillig)', maxlength: 200 });
  from.onchange = () => { to.min = from.value; if (!to.value || to.value < from.value) to.value = from.value; };
  const m = modal([
    h('h2', {}, 'Ferien eintragen'),
    h('p', { class: 'muted small' }, 'An diesen Tagen wirst du in allen Plänen als abwesend (F) eingetragen. Das gilt auch für Monate, die erst später geplant werden.'),
    h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', {}, 'Von'), from), h('div', { class: 'field grow' }, h('label', {}, 'Bis'), to)),
    h('div', { class: 'field' }, h('label', {}, 'Notiz (freiwillig)'), note),
    h('div', { class: 'actions' },
      h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async e => {
        if (!from.value) return toast('Bitte das erste Datum wählen', true);
        const r = await busy(e.target, () => driver.call('d_add_absence', { p_start: from.value, p_end: to.value || from.value, p_note: note.value }));
        m.close();
        if (r.conflicts) modal([h('h2', {}, 'Ferien eingetragen'),
          h('p', {}, r.conflicts === 1 ? 'In deinen Ferien bist du an einem Tag schon eingeteilt.' : `In deinen Ferien bist du an ${r.conflicts} Tagen schon eingeteilt.`),
          h('p', { class: 'muted small' }, 'Das Büro hat dafür automatisch eine Abmeldung erhalten und sucht Ersatz. Bis sie bestätigt ist, bleibst du im Plan.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: ev => { ev.target.closest('.modal-bg').remove(); viewHome(); } }, 'Verstanden'))]);
        else { toast('Ferien eingetragen – schöne Zeit!'); viewHome(); }
      } }, 'Eintragen')),
  ]);
}

function icsFor(list, settings) {
  const ics = buildIcs(list.map(n => ({ date: n.date, others: n.others, driverId: driver.id })), settings);
  downloadIcs(list.length === 1 ? `MZD-Einsatz-${list[0].date}.ics` : 'MZD-Einsaetze.ics', ics);
  toast(list.length === 1 ? 'Kalendereintrag wird geöffnet' : `${list.length} Kalendereinträge werden geöffnet`);
}

function askCancel(date) { requestModal(date, 'abmelden'); }

export function requestModal(date, kind, after) {
  let reason = 'abwesend';
  let how = 'tausch';
  const msg = h('textarea', { placeholder: kind === 'abmelden' ? 'z. B. Arzttermin' : 'z. B. Ich könnte auch am Vormittag helfen' });
  const reasons = h('div', { class: 'chips' }, [['abwesend', 'Abwesend / Termin'], ['krank', 'Krank'], ['anderes', 'Anderes']].map(([v, l]) =>
    h('button', { class: 'chip' + (v === reason ? ' on' : ''), onclick: e => {
      reason = v; reasons.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); e.target.classList.add('on');
    } }, l)));
  const info = h('p', { class: 'muted small' });
  const reasonField = h('div', { class: 'field' }, h('label', {}, 'Grund'), reasons);
  const sendBtn = h('button', { class: 'btn primary' }, 'Anfrage senden');
  const setHow = v => {
    how = v;
    howBox.querySelectorAll('.how').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    reasonField.hidden = v === 'tausch';
    info.textContent = v === 'tausch'
      ? 'Die anderen Fahrerinnen und Fahrer sehen deinen Einsatz und können ihn übernehmen. Sobald jemand zusagt und das Büro bestätigt, bist du frei. Bis dahin bleibst du eingeteilt.'
      : 'Deine Anfrage geht an Tim und die Zentralen Dienste, sie suchen Ersatz. Bis sie bestätigt ist, bleibst du eingeteilt. Bei kurzfristigen Ausfällen bitte zusätzlich anrufen: 061 425 98 00.';
    sendBtn.textContent = v === 'tausch' ? 'Einsatz anbieten' : 'Anfrage senden';
  };
  const howBox = h('div', { class: 'how-box' },
    h('button', { class: 'how', 'data-v': 'tausch', onclick: () => setHow('tausch') }, icon('swap', 20), h('b', {}, 'Einsatz abgeben'), h('span', {}, 'Jemand anderes übernimmt')),
    h('button', { class: 'how', 'data-v': 'abmelden', onclick: () => setHow('abmelden') }, icon('calX', 20), h('b', {}, 'Abmelden'), h('span', {}, 'Das Büro sucht Ersatz')));
  if (kind === 'abmelden') setHow(date === todayIso() || date === addDays(todayIso(), 1) ? 'abmelden' : 'tausch');
  else info.textContent = 'Deine Anfrage geht an Tim und die Zentralen Dienste. Du wirst eingeteilt, sobald sie bestätigt ist.';
  const m = modal([
    h('h2', {}, kind === 'abmelden' ? 'Ich kann nicht fahren' : 'Ich kann zusätzlich fahren'),
    h('p', {}, h('b', {}, fmtFull(date))),
    kind === 'abmelden' ? howBox : null,
    info,
    kind === 'abmelden' ? reasonField : null,
    h('div', { class: 'field' }, h('label', {}, 'Nachricht (freiwillig)'), msg),
    h('div', { class: 'actions' },
      h('button', { class: 'btn light', onclick: () => m.close() }, 'Abbrechen'),
      sendBtn),
  ]);
  sendBtn.onclick = async () => {
    if (kind === 'abmelden' && how === 'tausch') {
      await busy(sendBtn, () => driver.call('d_offer_swap', { p_date: date, p_message: msg.value }));
      m.close(); toast('Dein Einsatz ist zum Übernehmen ausgeschrieben'); (after || viewHome)(); return;
    }
    await busy(sendBtn, () => driver.call('d_request', { p_date: date, p_kind: kind, p_reason: kind === 'abmelden' ? reason : null, p_message: msg.value }));
    m.close(); toast('Anfrage gesendet'); (after || viewHome)();
  };
}

// ---------------- Einsatzplan (alle) ----------------
let planState = { month: null, view: null, showAbsent: false, fromToday: true };
export async function viewPlan() {
  if (!driver.token) { location.hash = '#/'; return; }
  if (!planState.view) planState.view = window.innerWidth >= 760 ? 'table' : 'list';
  const body = h('div', {}, h('p', { class: 'muted' }, 'Wird geladen …'));
  const remount = () => mount(planState.view === 'table' ? shell('plan', 'wide', body) : shell('plan', body));
  remount();
  let data;
  try { [data] = await Promise.all([driver.call('d_plans'), myAvatars()]); } catch (e) { fill(body, h('div', { class: 'card alert' }, errText(e))); return; }
  if (!data.periods.length) { fill(body, h('h1', {}, 'Einsatzplan'), h('div', { class: 'card' }, 'Es ist noch kein Plan veröffentlicht.')); return; }

  const cells = new Map();
  for (const [date, drv, p] of data.cells) cells.set(key(date, drv), { p });
  const changed = new Set(data.changed.map(([date, drv]) => key(date, drv)));
  const months = monthsOf(data.days);
  const monthKeys = [...months.keys()];
  const todayM = todayIso().slice(0, 7);
  if (!planState.month || !months.has(planState.month)) planState.month = months.has(todayM) ? todayM : monthKeys[monthKeys.length - 1];

  const draw = () => {
    const mk = planState.month;
    const days = months.get(mk);
    const period = data.periods.find(p => p.id === days[0].period_id);
    const drivers = data.drivers.filter(dr => days.some(dy => cells.has(key(dy.date, dr.id))));
    const idx = monthKeys.indexOf(mk);
    const [y, m] = mk.split('-').map(Number);
    const today = todayIso();
    const nav = h('div', { class: 'month-nav' },
      h('button', { class: 'btn light', disabled: idx <= 0, onclick: () => { planState.month = monthKeys[idx - 1]; draw(); }, 'aria-label': 'Vorheriger Monat' }, '‹'),
      h('h2', {}, `${MONTHS[m - 1]} ${y}`),
      h('button', { class: 'btn light', disabled: idx >= monthKeys.length - 1, onclick: () => { planState.month = monthKeys[idx + 1]; draw(); }, 'aria-label': 'Nächster Monat' }, '›'));
    const setView = v => { planState.view = v; remount(); draw(); };
    const tools = h('div', { class: 'row between', style: { marginBottom: '.8rem' } },
      h('span', { class: 'small muted' }, `Version vom ${fmtStamp(period.changed_at)}`),
      h('div', { class: 'row' },
        h('div', { class: 'view-toggle' },
          h('button', { class: planState.view === 'list' ? 'on' : '', onclick: () => setView('list') }, 'Liste'),
          h('button', { class: planState.view === 'table' ? 'on' : '', onclick: () => setView('table') }, 'Tabelle')),
        h('a', { class: 'btn ghost sm', href: `#/druck/${period.id}/${mk}`, target: '_blank' }, icon('printer', 17), 'Drucken')));
    let content;
    if (planState.view === 'table') {
      const hasFuture = days.some(dy => dy.date >= today) && days.some(dy => dy.date < today);
      const shownDays = planState.fromToday && hasFuture ? days.filter(dy => dy.date >= addDays(today, -((d(today).getDay() + 6) % 7))) : days;
      const absent = h('input', { type: 'checkbox', checked: planState.showAbsent, onchange: e => { planState.showAbsent = e.target.checked; draw(); } });
      const fromToday = h('input', { type: 'checkbox', checked: planState.fromToday, onchange: e => { planState.fromToday = e.target.checked; draw(); } });
      content = h('div', {},
        h('div', { class: 'table-tools' },
          h('label', { class: 'check' }, absent, 'Abwesenheiten (F) zeigen'),
          hasFuture ? h('label', { class: 'check' }, fromToday, 'Erst ab dieser Woche') : null,
          h('span', { class: 'small muted' }, 'Deine Spalte ist grün hinterlegt.')),
        h('div', { class: 'grid-wrap' }, planTable({ days: shownDays, drivers, cells, meId: data.me, changed, compact: true, quiet: !planState.showAbsent, dimPast: true })),
        h('div', { style: { marginTop: '.7rem' } }, legend()));
    } else {
      content = h('div', {}, days.filter(dy => !(dy.closed && dy.note === 'Wochenende')).map(dy => {
        if (dy.closed) return h('div', { class: 'dayplan closed' }, `${fmtShort(dy.date)} – ${dy.note || 'kein Dienst'}`);
        const ones = data.drivers.filter(dr => (cells.get(key(dy.date, dr.id)) || {}).p === '1');
        const es = data.drivers.filter(dr => (cells.get(key(dy.date, dr.id)) || {}).p === 'E');
        const mine = (cells.get(key(dy.date, data.me)) || {}).p;
        const ok = ones.length >= dy.required;
        const past = dy.date < today;
        return h('div', { class: 'dayplan' + (mine === '1' ? ' me' : '') + (past ? ' past' : '') },
          h('div', { class: 'top' },
            h('b', {}, fmtLong(dy.date), dy.date === today ? h('span', { class: 'pill green', style: { marginLeft: '.4rem' } }, 'heute') : null),
            h('span', { class: ok ? 'count-ok' : 'count-low' }, ok ? `${ones.length}/${dy.required}` : `fehlt ${dy.required - ones.length}`)),
          h('div', { class: 'names-line' },
            ones.map(dr => h('span', { class: 'nm' + (dr.id === data.me ? ' me' : '') }, dr.name, changed.has(key(dy.date, dr.id)) ? h('span', { class: 'dot', title: 'kürzlich geändert' }) : null)),
            es.map(dr => h('span', { class: 'nm e' + (dr.id === data.me ? ' me' : '') }, 'Ersatz: ' + dr.name))),
          !past && mine !== '1' && !ok ? h('button', { class: 'btn ghost sm', style: { marginTop: '.3rem' },
            onclick: () => requestModal(dy.date, 'zusatz', viewPlan) }, icon('plus', 17), 'Ich kann an diesem Tag fahren') : null);
      }), h('p', { class: 'small muted' }, h('span', { class: 'changed-dot' }), ' = in den letzten Tagen geändert'));
    }
    fill(body, h('h1', {}, 'Einsatzplan'), nav, tools, content);
  };
  draw();
}

// ---------------- Umfrage ----------------
export async function viewForm(periodId) {
  if (!driver.token) { location.hash = '#/'; return; }
  const body = h('div', {}, h('p', { class: 'muted' }, 'Wird geladen …'));
  mount(shell('home', body));
  let data;
  try { data = await driver.call('d_form', { p_period: periodId }); } catch (e) { fill(body, h('div', { class: 'card alert' }, errText(e))); return; }
  const p = data.period;
  const editable = p.status === 'offen';
  const wishes = new Map(data.days.filter(x => !x.closed && !x.ferien).map(x => [x.date, x.wish || null]));
  const ferienDays = data.days.filter(x => !x.closed && x.ferien).length;
  let dirty = false;
  const counter = h('div', { class: 'counter' });
  const saveBtn = h('button', { class: 'btn grow' }, data.submitted_at ? 'Änderungen speichern' : 'Speichern & abgeben');

  const updateCounter = () => {
    const c = { kann: 0, ersatz: 0, nicht: 0, leer: 0 };
    for (const v of wishes.values()) c[v || 'leer']++;
    counter.innerHTML = `<b>${c.kann}</b>× Fahren · <b>${c.ersatz}</b>× Ersatz · <b>${c.nicht}</b>× Nein` + (c.leer ? ` · <span style="color:var(--warn)"><b>${c.leer}</b> offen</span>` : '');
  };
  const rows = new Map();
  const setWish = (date, v, fromTool = false) => {
    if (!editable) return;
    wishes.set(date, v); dirty = true;
    const r = rows.get(date);
    if (r) r.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    if (!fromTool) updateCounter();
  };

  const list = h('div');
  let lastWeek = null;
  for (const day of data.days) {
    const wd = d(day.date).getDay();
    if (wd === 0 || wd === 6) continue;
    const wk = weekNo(day.date);
    if (wk !== lastWeek) {
      const mon = addDays(day.date, 1 - (wd || 7)), fri = addDays(mon, 4);
      list.append(h('div', { class: 'week-head' }, `Woche vom ${fmtDay(mon)} bis ${fmtDay(fri)}`)); lastWeek = wk;
    }
    if (day.closed) { list.append(h('div', { class: 'wish-row closed' }, h('div', { class: 'day' }, fmtShort(day.date)), day.note || 'kein Dienst')); continue; }
    if (day.ferien) { list.append(h('div', { class: 'wish-row ferien' }, h('div', { class: 'day' }, h('b', {}, WD[wd] + ' ' + d(day.date).getDate() + '.'), h('span', {}, MONTHS[d(day.date).getMonth()])),
      h('span', { class: 'pill red' }, icon('palm', 13), ' Ferien'))); continue; }
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': fmtLong(day.date) },
      [['kann', [icon('check', 18), 'Fahren']], ['ersatz', 'Ersatz'], ['nicht', [icon('x', 18), 'Nein']]].map(([v, l]) =>
        h('button', { 'data-v': v, class: wishes.get(day.date) === v ? 'on' : '', disabled: !editable, 'aria-pressed': wishes.get(day.date) === v ? 'true' : 'false',
          onclick: () => setWish(day.date, wishes.get(day.date) === v ? null : v) }, l)));
    const row = h('div', { class: 'wish-row' },
      h('div', { class: 'day' }, h('b', {}, WD[wd] + ' ' + d(day.date).getDate() + '.'), h('span', {}, MONTHS[d(day.date).getMonth()])), seg);
    rows.set(day.date, row);
    list.append(row);
  }

  // Schnell ausfüllen
  const wdSel = new Set();
  const wdChips = h('div', { class: 'chips' }, [1, 2, 3, 4, 5].map(i => h('button', { class: 'chip', onclick: e => {
    wdSel.has(i) ? wdSel.delete(i) : wdSel.add(i); e.target.classList.toggle('on');
  } }, WD_LONG[i])));
  const from = h('input', { type: 'date', min: p.start_date, max: p.end_date });
  const to = h('input', { type: 'date', min: p.start_date, max: p.end_date });
  const tools = editable ? h('details', { class: 'card tools' },
    h('summary', {}, icon('zap', 18), ' Schnell ausfüllen'),
    h('div', { class: 'field' }, h('label', {}, 'An diesen Wochentagen kann ich fahren:'), wdChips),
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', onclick: () => {
        if (!wdSel.size) return toast('Bitte zuerst Wochentage antippen', true);
        for (const dt of wishes.keys()) setWish(dt, wdSel.has(d(dt).getDay()) ? 'kann' : 'nicht', true);
        updateCounter(); toast('Übernommen – du kannst einzelne Tage noch anpassen');
      } }, 'Übernehmen'),
      h('span', { class: 'small muted' }, 'Alle anderen Tage werden auf «Nein» gesetzt.')),
    h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '1rem 0' } }),
    h('div', { class: 'field' }, h('label', {}, 'Ferien / abwesend von – bis:'), h('div', { class: 'row' }, from, to)),
    h('button', { class: 'btn sm', onclick: () => {
      if (!from.value) return toast('Bitte Datum wählen', true);
      const t = to.value || from.value; let n = 0;
      for (const dt of wishes.keys()) if (dt >= from.value && dt <= t) { setWish(dt, 'nicht', true); n++; }
      updateCounter(); toast(`${n} Tage auf «Nein» gesetzt`);
    } }, 'Als abwesend eintragen'),
    h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '1rem 0' } }),
    h('div', { class: 'row' },
      h('button', { class: 'btn light sm', onclick: () => { for (const dt of wishes.keys()) if (!wishes.get(dt)) setWish(dt, 'ersatz', true); updateCounter(); } }, 'Offene Tage → Ersatz'),
      h('button', { class: 'btn light sm', onclick: () => { for (const dt of wishes.keys()) if (!wishes.get(dt)) setWish(dt, 'nicht', true); updateCounter(); } }, 'Offene Tage → Nein'))) : null;

  saveBtn.onclick = async () => {
    const empty = [...wishes.values()].filter(v => !v).length;
    if (empty && !await confirmBox('Noch nicht alle Tage ausgefüllt', `${empty} Tage sind noch offen. Trotzdem speichern? Offene Tage gelten als «keine Angabe».`, 'Trotzdem speichern')) return;
    await busy(saveBtn, () => driver.call('d_save_form', { p_period: p.id, p_items: [...wishes].map(([date, wish]) => ({ date, wish })) }));
    dirty = false;
    toast('Gespeichert – herzlichen Dank!');
    location.hash = '#/home';
  };
  window.onbeforeunload = () => (dirty ? true : undefined);
  window.addEventListener('hashchange', () => { window.onbeforeunload = null; }, { once: true });

  updateCounter();
  fill(body, 
    h('a', { href: '#/home', class: 'btn ghost sm', style: { marginLeft: '-.6rem' } }, '‹ Zurück'),
    h('h1', {}, p.title),
    h('p', {}, editable
      ? `Bitte trage für jeden Tag ein, ob du fahren kannst.${p.deadline ? ' Eintragen bis ' + fmtLong(p.deadline) + '.' : ''}`
      : 'Die Umfrage ist geschlossen. Hier siehst du, was du eingetragen hast.'),
    p.note ? h('div', { class: 'banner info' }, p.note) : null,
    ferienDays ? h('div', { class: 'banner info' }, icon('palm', 16), ` ${ferienDays} Tage sind wegen deiner Ferien schon auf «Nein» gesetzt. Ändern kannst du das auf der Startseite unter «Meine Ferien».`) : null,
    h('div', { class: 'card' }, h('div', { class: 'legend' },
      h('span', {}, h('b', { class: 'code-1' }, icon('check', 14)), 'Fahren – ich kann gerne fahren'),
      h('span', {}, h('b', { class: 'code-E' }, 'E'), 'Ersatz – nur wenn es mich braucht'),
      h('span', {}, h('b', { class: 'code-F' }, icon('x', 14)), 'Nein – ich kann nicht (Ferien, Termin)')),
      h('p', { class: 'small muted', style: { margin: '.6rem 0 0' } }, 'Ein Einsatz dauert jeweils von 11 bis 13 Uhr. Ob du wirklich eingeteilt wirst, siehst du, sobald der Plan veröffentlicht ist.')),
    tools, list,
    editable ? h('div', { class: 'sticky-save' }, h('div', { class: 'inner' }, counter, saveBtn)) : null,
    h('div', { style: { height: '4rem' } }));
}

// ---------------- Konto ----------------
export async function viewKonto() {
  if (!driver.token) { location.hash = '#/'; return; }
  const oldPin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'current-password' });
  const newPin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'new-password' });
  const newPin2 = h('input', { type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'new-password' });
  const avBox = h('div', { class: 'av-edit' });
  const drawAv = () => {
    const has = !!avatarsNow()[driver.id];
    fill(avBox, avatar(driver.id, driver.name, 'avatar av-big'),
      h('div', { class: 'av-actions' },
        h('button', { class: 'btn', onclick: async e => {
          let url;
          try { url = await pickImage(); } catch (err) { return toast(err.message, true); }
          if (!url) return;
          await busy(e.target, () => driver.call('d_set_avatar', { p_data: url }));
          setOwnAvatar(driver.id, url); drawAv(); toast('Profilbild gespeichert');
        } }, icon('camera', 18), has ? 'Anderes Foto' : 'Foto wählen'),
        has ? h('button', { class: 'btn ghost', onclick: async e => {
          if (!await confirmBox('Profilbild entfernen?', 'Dann erscheinen wieder deine Anfangsbuchstaben.', 'Entfernen')) return;
          await busy(e.target, () => driver.call('d_set_avatar', { p_data: null }));
          setOwnAvatar(driver.id, null); drawAv(); toast('Profilbild entfernt');
        } }, 'Entfernen') : null));
  };
  mount(shell('konto',
    h('h1', { class: 'd-hello' }, driver.name),
    h('div', { class: 'card' }, h('h2', {}, 'Profilbild'),
      h('p', { class: 'small muted' }, 'Freiwillig. Dein Bild sehen nur angemeldete Fahrerinnen und Fahrer und das Büro, zum Beispiel im Einsatzplan. Auf der Anmeldeseite mit den Namen erscheint es nicht.'),
      avBox),
    pushCard('driver'),
    h('div', { class: 'card' }, h('h2', {}, 'Darstellung'),
      h('p', { class: 'small muted' }, 'Hell, dunkel oder automatisch wie dein Handy.'), themeControl()),
    h('div', { class: 'card' },
      h('h2', {}, 'Kalender'),
      h('p', { class: 'muted' }, 'Lade alle deine geplanten Einsätze als Kalendereinträge herunter (jeweils 11–13 Uhr mit Erinnerung eine Stunde vorher). Nach Planänderungen einfach nochmals laden: bestehende Einträge werden ersetzt.'),
      h('button', { class: 'btn', onclick: async e => {
        const data = homeCache || await busy(e.target, () => driver.call('d_home'));
        if (!data.next.length) return toast('Zurzeit sind keine Einsätze geplant');
        icsFor(data.next, unwrapSettings(data.settings));
      } }, icon('calendarAdd', 18), 'Meine Einsätze in den Kalender')),
    h('div', { class: 'card' },
      h('h2', {}, 'PIN ändern'),
      h('div', { class: 'field' }, h('label', {}, 'Bisheriger PIN'), oldPin),
      h('div', { class: 'field' }, h('label', {}, 'Neuer PIN (4 Ziffern)'), newPin),
      h('div', { class: 'field' }, h('label', {}, 'Neuer PIN wiederholen'), newPin2),
      h('button', { class: 'btn', onclick: async e => {
        if (newPin.value !== newPin2.value) return toast('Die neuen PINs stimmen nicht überein', true);
        await busy(e.target, () => driver.call('d_change_pin', { p_old: oldPin.value, p_new: newPin.value }));
        oldPin.value = newPin.value = newPin2.value = '';
        toast('PIN geändert');
      } }, 'PIN speichern')),
    h('div', { class: 'card' },
      h('h2', {}, 'Als App speichern'),
      isStandalone() ? h('p', { class: 'muted' }, icon('checkCircle', 18, 'ok-ic'), ' Du benutzt den Einsatzplan bereits als App auf dem Home-Bildschirm.')
        : h('p', { class: 'muted' }, 'Lege den Einsatzplan mit dem blau-grünen Symbol auf deinen Home-Bildschirm. Dann öffnest du ihn mit einem Tipp wie eine App.'),
      isStandalone() ? null : h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#/app' }, icon('app', 18), 'Anleitung iPhone / Android'))),
    h('div', { class: 'card' },
      h('h2', {}, 'Fragen?'),
      h('p', {}, 'Tim Wehrli, Mahlzeitendienst', h('br'), h('a', { href: 'tel:+41763660161' }, '076 366 01 61'), ' · ',
        h('a', { href: 'mailto:mzdplus@spitex-abs.ch' }, 'mzdplus@spitex-abs.ch')),
      h('p', {}, 'Spitex ABS, Zentrale Dienste', h('br'), h('a', { href: 'tel:+41614259800' }, '061 425 98 00'))),
    h('button', { class: 'btn danger light block', onclick: async () => {
      if (!await confirmBox('Abmelden?', 'Beim nächsten Mal brauchst du wieder deinen PIN.', 'Abmelden')) return;
      try { await driver.call('d_logout'); } catch { }
      driver.clear(); location.hash = '#/';
    } }, 'Abmelden')));
  drawAv();
  await myAvatars(true);
  drawAv();
}

// Beschreibung einer Planänderung in Alltagssprache
function changeText(oldP, newP) {
  const was = { '1': 'eingeteilt', 'E': 'als Ersatz eingeteilt', 'F': 'als abwesend eingetragen', 'K': 'als krank eingetragen' };
  if (newP === '1') return { text: oldP === 'E' ? 'Vom Ersatz zum Einsatz: du fährst an diesem Tag.' : 'Neu eingeteilt: du fährst an diesem Tag.', icon: 'userCheck', cls: 'add' };
  if (oldP === '1' && newP === 'F') return { text: 'Einsatz gestrichen: du bist als abwesend eingetragen.', icon: 'calX', cls: 'del' };
  if (oldP === '1' && newP === 'K') return { text: 'Einsatz gestrichen: du bist als krank eingetragen. Gute Besserung!', icon: 'calX', cls: 'del' };
  if (oldP === '1' && !newP) return { text: 'Einsatz gestrichen: du fährst an diesem Tag nicht.', icon: 'calX', cls: 'del' };
  if (newP === 'E') return { text: 'Du bist jetzt als Ersatz eingeteilt.', icon: 'calClock', cls: 'info' };
  if (!newP) return { text: `Nicht mehr ${was[oldP] || 'eingetragen'}.`, icon: 'calClock', cls: 'info' };
  return { text: `Jetzt ${was[newP] || 'geändert (' + newP + ')'}.`, icon: 'calClock', cls: 'info' };
}

// ---------------- Nachrichten ----------------
let chatTimer = null;
export async function viewChat() {
  if (!driver.token) { location.hash = '#/'; return; }
  clearInterval(chatTimer);
  unreadMsg = 0;
  const list = h('div', { class: 'chat-list' }, h('p', { class: 'muted' }, 'Wird geladen …'));
  const input = h('textarea', { rows: 2, placeholder: 'Nachricht an Tim und die Zentralen Dienste …', maxlength: 2000 });
  const send = h('button', { class: 'btn', 'aria-label': 'Senden' }, icon('send', 18), 'Senden');
  const box = h('div', { class: 'chat-input' }, input, send);
  mount(shell('chat', h('h1', { class: 'd-hello' }, 'Nachrichten'),
    h('p', { class: 'small muted' }, 'Hier schreibst du dem Mahlzeitendienst. Antworten und Mitteilungen an alle erscheinen hier.'),
    list, box));
  let lastId = null;
  const load = async (scroll) => {
    try {
      const r = await driver.call('d_messages');
      const last = r.messages.length ? r.messages[r.messages.length - 1].id : null;
      if (last === lastId && !scroll) return;
      lastId = last;
      fill(list, r.messages.length ? renderBubbles(r.messages) : h('div', { class: 'card empty' }, icon('chats', 30, 'big-ic'), h('div', {}, 'Noch keine Nachrichten.')));
      requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
    } catch (e) { fill(list, h('div', { class: 'card alert' }, errText(e))); }
  };
  send.onclick = async () => {
    if (!input.value.trim()) return;
    await busy(send, () => driver.call('d_send_message', { p_body: input.value }));
    input.value = ''; load(true);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send.click(); });
  await load(true);
  chatTimer = setInterval(() => { if (location.hash.startsWith('#/nachrichten')) load(false); else clearInterval(chatTimer); }, 20000);
}

export function renderBubbles(msgs) {
  let lastDay = null;
  const out = [];
  for (const m of msgs) {
    const day = iso(new Date(m.at));
    if (day !== lastDay) { out.push(h('div', { class: 'chat-day' }, day === todayIso() ? 'Heute' : fmtLong(day))); lastDay = day; }
    const t = new Date(m.at);
    out.push(h('div', { class: 'bubble ' + (m.mine ? 'mine' : 'theirs') + (m.all ? ' all' : '') },
      !m.mine || m.all ? h('div', { class: 'b-author' }, m.all ? [icon('megaphone', 13), ' Mitteilung an alle · ', m.author || ''] : (m.author || '')) : null,
      h('div', { class: 'b-body' }, m.body),
      h('div', { class: 'b-time' }, `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`)));
  }
  return out;
}
