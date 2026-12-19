// Plan-Tabelle wie im bisherigen Excel: Zeilen = Tage, Spalten = Fahrer
import { h, d, WD, todayIso } from './ui.js';

export const key = (date, driverId) => date + '|' + driverId;

export function istCount(cells, date, drivers) {
  let n = 0;
  for (const dr of drivers) { const c = cells.get(key(date, dr.id)); if (c && c.p === '1') n++; }
  return n;
}

/**
 * opts: days[], drivers[], cells Map, meId, editable, mode ('plan'|'wish'),
 *       changed Set, requests Set, onCell(td, day, driver), onSum(td, day), print
 */
export function planTable(opts) {
  const { days, drivers, cells, meId, editable, mode = 'plan', changed = new Set(), requests = new Set(), print = false } = opts;
  const today = todayIso();
  const thead = h('thead', {}, h('tr', {},
    h('th', { class: 'date' }, 'Datum'),
    drivers.map(dr => h('th', { class: dr.id === meId ? 'me' : null, title: dr.name }, dr.name)),
    h('th', {}, print ? 'Ist / Soll' : 'Ist / Soll')));
  const tbody = h('tbody');
  let prevWeek = null;
  for (const day of days) {
    const dt = d(day.date);
    const wd = dt.getDay();
    const weekStart = wd === 1 || (prevWeek !== null && wd < prevWeek);
    prevWeek = wd;
    const tr = h('tr', { class: [day.closed ? 'closed' : '', weekStart ? 'weekstart' : '', day.date === today ? 'today' : ''].join(' ') });
    tr.append(h('td', { class: 'date' }, h('span', { class: 'wd' }, WD[wd]), `${dt.getDate()}.${dt.getMonth() + 1}.`));
    if (day.closed) {
      tr.append(h('td', { class: 'note-cell', colspan: drivers.length + 1 }, day.note || ''));
      if (editable && opts.onSum) {
        tr.lastChild.style.cursor = 'pointer';
        tr.lastChild.title = 'Tag bearbeiten';
        tr.lastChild.addEventListener('click', e => opts.onSum(e.currentTarget, day));
      }
      tbody.append(tr);
      continue;
    }
    for (const dr of drivers) {
      const c = cells.get(key(day.date, dr.id)) || {};
      const cls = ['cell'];
      if (editable) cls.push('edit');
      if (mode === 'wish' || editable) { if (c.w) cls.push('w-' + c.w); }
      if (changed.has(key(day.date, dr.id))) cls.push('chg');
      if (requests.has(key(day.date, dr.id))) cls.push('req');
      const shown = mode === 'wish' ? null : c.p;
      const td = h('td', { class: cls.join(' '), 'data-date': day.date, 'data-driver': dr.id,
        title: editable ? `${dr.name} · ${WD[wd]} ${dt.getDate()}.${dt.getMonth() + 1}.` + (c.w ? ` · Wunsch: ${c.w}` : '') + (c.n ? ` · «${c.n}»` : '') : null },
        shown ? h('span', { class: 'code code-' + shown }, shown) :
          (mode === 'wish' && c.w ? h('span', { class: 'code code-' + ({ kann: '1', ersatz: 'E', nicht: 'F' }[c.w]) }, { kann: '✓', ersatz: 'E', nicht: '✕' }[c.w]) : ''));
      if (editable && opts.onCell) {
        td.tabIndex = 0;
        td.addEventListener('click', () => opts.onCell(td, day, dr));
        td.addEventListener('keydown', e => opts.onKey && opts.onKey(e, td, day, dr));
      }
      tr.append(td);
    }
    const ist = istCount(cells, day.date, drivers);
    const cls = ist < day.required ? 'low' : ist > day.required ? 'over' : 'ok';
    const sumTd = h('td', { class: 'sum ' + cls });
    if (editable && opts.onSum) {
      sumTd.append(h('button', { title: 'Anzahl benötigter Fahrer ändern', onclick: e => opts.onSum(e.currentTarget, day) }, `${ist} / ${day.required}`));
    } else sumTd.append(`${ist} / ${day.required}`);
    tr.append(sumTd);
    tbody.append(tr);
  }
  const tfoot = h('tfoot', {}, h('tr', {},
    h('td', { class: 'date' }, 'Fahrten'),
    drivers.map(dr => {
      let n = 0;
      for (const day of days) { const c = cells.get(key(day.date, dr.id)); if (!day.closed && c && c.p === '1') n++; }
      return h('td', {}, n || '');
    }),
    h('td', {}, '')));
  return h('table', { class: 'plan' }, thead, tbody, tfoot);
}

export function monthsOf(days) {
  const m = new Map();
  for (const day of days) { const k = day.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(day); }
  return m;
}
