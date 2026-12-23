// Plan-Tabelle: Zeilen = Tage, Spalten = Fahrer
// Übersichtlich: Wochen als Zwischenzeilen, Wochenenden zusammengefasst,
// eigene Spalte hervorgehoben, Fadenkreuz beim Überfahren, Besetzung als Balken.
import { h, d, WD, MONTHS, todayIso, weekNo, initials } from './ui.js';
import { icon } from './icons.js';
import { avatar } from './avatar.js';

export const key = (date, driverId) => date + '|' + driverId;

export function istCount(cells, date, drivers) {
  let n = 0;
  for (const dr of drivers) { const c = cells.get(key(date, dr.id)); if (c && c.p === '1') n++; }
  return n;
}

/**
 * opts: days[], drivers[], cells Map, meId, editable, mode ('plan'|'wish'),
 *       changed Set, requests Set, onCell, onSum, onKey, print,
 *       compact (Wochenenden ausblenden, Wochen-Zeilen), quiet (Abwesenheiten dezent), dimPast
 */
export function planTable(opts) {
  const { days, drivers, cells, meId, editable, mode = 'plan', changed = new Set(), requests = new Set(),
    print = false, compact = true, quiet = false, dimPast = false } = opts;
  const today = todayIso();
  const cols = drivers.length + 2;
  const thead = h('thead', {}, h('tr', {},
    h('th', { class: 'date' }, 'Datum'),
    drivers.map((dr, i) => h('th', { class: dr.id === meId ? 'me' : null, title: dr.name, 'data-ci': i },
      avatar(dr.id, dr.name, 'av'), dr.name)),
    h('th', {}, 'Besetzt')));
  const tbody = h('tbody');
  let lastWeek = null;
  for (const day of days) {
    const dt = d(day.date);
    const wd = dt.getDay();
    const weekend = wd === 0 || wd === 6;
    if (compact && weekend && (!day.note || day.note === 'Wochenende')) continue;
    const wk = weekNo(day.date);
    if (compact && wk !== lastWeek) {
      const mon = new Date(dt); mon.setDate(dt.getDate() - ((wd + 6) % 7));
      const fri = new Date(mon); fri.setDate(mon.getDate() + 4);
      const label = mon.getMonth() === fri.getMonth()
        ? `KW ${wk} · ${mon.getDate()}.–${fri.getDate()}. ${MONTHS[fri.getMonth()]}`
        : `KW ${wk} · ${mon.getDate()}. ${MONTHS[mon.getMonth()]} – ${fri.getDate()}. ${MONTHS[fri.getMonth()]}`;
      tbody.append(h('tr', { class: 'week' }, h('td', { colspan: cols }, h('span', { class: 'wk-label' }, label))));
      lastWeek = wk;
    }
    const cls = [day.closed ? 'closed' : 'day', day.date === today ? 'today' : '', dimPast && day.date < today ? 'past' : ''].join(' ');
    const tr = h('tr', { class: cls });
    tr.append(h('td', { class: 'date' }, h('span', { class: 'wd' }, WD[wd]), h('span', { class: 'dn' }, `${dt.getDate()}.${dt.getMonth() + 1}.`)));
    if (day.closed) {
      const note = h('td', { class: 'note-cell', colspan: drivers.length + 1 }, day.note || 'kein Dienst');
      if (editable && opts.onSum) {
        note.style.cursor = 'pointer'; note.title = 'Tag bearbeiten';
        note.addEventListener('click', e => opts.onSum(e.currentTarget, day));
      }
      tr.append(note);
      tbody.append(tr);
      continue;
    }
    drivers.forEach((dr, i) => {
      const c = cells.get(key(day.date, dr.id)) || {};
      const cl = ['cell'];
      if (editable) cl.push('edit');
      if ((mode === 'wish' || editable) && c.w) cl.push('w-' + c.w);
      if (dr.id === meId) cl.push('col-me');
      if (changed.has(key(day.date, dr.id))) cl.push('chg');
      if (requests.has(key(day.date, dr.id))) cl.push('req');
      const shown = mode === 'wish' ? null : c.p;
      const content = shown ? h('span', { class: 'code code-' + shown }, shown)
        : (mode === 'wish' && c.w ? h('span', { class: 'code code-' + ({ kann: '1', ersatz: 'E', nicht: 'F' }[c.w]) }, c.w === 'kann' ? icon('check', 14) : c.w === 'nicht' ? icon('x', 14) : 'E') : '');
      const td = h('td', { class: cl.join(' '), 'data-date': day.date, 'data-driver': dr.id, 'data-ci': i,
        title: `${dr.name} · ${WD[wd]} ${dt.getDate()}.${dt.getMonth() + 1}.` + (editable && c.w ? ` · Wunsch: ${c.w}` : '') + (editable && c.n ? ` · «${c.n}»` : '') }, content);
      if (editable && opts.onCell) {
        td.tabIndex = 0;
        td.addEventListener('click', () => opts.onCell(td, day, dr));
        td.addEventListener('keydown', e => opts.onKey && opts.onKey(e, td, day, dr));
      }
      tr.append(td);
    });
    const ist = istCount(cells, day.date, drivers);
    const state = ist < day.required ? 'low' : ist > day.required ? 'over' : 'ok';
    const pct = Math.min(100, Math.round(ist / Math.max(1, day.required) * 100));
    const label = [`${ist} / ${day.required}`, h('span', { class: 'bar' }, h('i', { style: { width: pct + '%' } }))];
    const sumTd = h('td', { class: 'sum ' + state, title: state === 'low' ? `Es fehlt ${day.required - ist}` : 'genügend Fahrer' });
    if (editable && opts.onSum) sumTd.append(h('button', { title: 'Anzahl benötigter Fahrer ändern', onclick: e => opts.onSum(e.currentTarget, day) }, label));
    else sumTd.append(...label);
    tr.append(sumTd);
    tbody.append(tr);
  }
  const tfoot = h('tfoot', {}, h('tr', {},
    h('td', { class: 'date' }, 'Fahrten'),
    drivers.map((dr, i) => {
      let n = 0;
      for (const day of days) { const c = cells.get(key(day.date, dr.id)); if (!day.closed && c && c.p === '1') n++; }
      return h('td', { class: dr.id === meId ? 'col-me' : null, 'data-ci': i }, n || '–');
    }),
    h('td', {}, '')));
  const table = h('table', { class: 'plan' + (quiet ? ' quiet' : '') }, thead, tbody, tfoot);

  // Fadenkreuz: Spalte der Zelle unter der Maus hervorheben
  if (!print) {
    let cur = null;
    table.addEventListener('mouseover', e => {
      const t = e.target.closest('[data-ci]');
      const ci = t ? t.dataset.ci : null;
      if (ci === cur) return;
      if (cur !== null) table.querySelectorAll(`[data-ci="${cur}"]`).forEach(x => x.classList.remove('hl'));
      cur = ci;
      if (ci !== null) table.querySelectorAll(`[data-ci="${ci}"]`).forEach(x => x.classList.add('hl'));
    });
    table.addEventListener('mouseleave', () => {
      if (cur !== null) table.querySelectorAll(`[data-ci="${cur}"]`).forEach(x => x.classList.remove('hl'));
      cur = null;
    });
  }
  return table;
}

export function monthsOf(days) {
  const m = new Map();
  for (const day of days) { const k = day.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(day); }
  return m;
}
