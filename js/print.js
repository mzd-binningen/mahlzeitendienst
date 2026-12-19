// Druckansicht (A4 quer) – ersetzt «Print to PDF» aus Excel
import { h, mount, errText, fmtStamp, MONTHS, legend, brand, pageSize } from './ui.js';
import { icon } from './icons.js';
import { driver } from './api.js';
import { staffPrintData } from './staff.js';
import { planTable, key, monthsOf } from './plan-table.js';

export async function viewPrint(periodId, month) {
  pageSize('landscape');
  mount(h('div', { class: 'boot' }, 'Druckansicht wird vorbereitet …'));
  let src = await staffPrintData(periodId);
  if (!src && driver.token) {
    try {
      const data = await driver.call('d_plans');
      const period = data.periods.find(p => p.id === periodId);
      if (period) src = {
        period: { ...period, published_at: period.changed_at },
        days: data.days.filter(x => x.period_id === periodId),
        drivers: data.drivers,
        cells: new Map(data.cells.map(([date, drv, p]) => [key(date, drv), { p }])),
      };
    } catch (e) { mount(h('div', { class: 'boot' }, errText(e))); return; }
  }
  if (!src) { mount(h('div', { class: 'boot' }, 'Bitte zuerst anmelden.')); return; }
  const { period, days, drivers, cells } = src;
  const months = monthsOf(days);
  const keys = month && months.has(month) ? [month] : [...months.keys()];
  const version = period.status && period.status !== 'veroeffentlicht' ? `Entwurf (${({ entwurf: 'Entwurf', offen: 'Umfrage offen', planung: 'in Planung' })[period.status]})`
    : `Version vom ${fmtStamp(period.changed_at || period.published_at)}`;
  document.title = `Einsatzplan ${period.title}`;
  mount(h('div', {},
    h('div', { class: 'print-bar no-print' },
      h('button', { class: 'btn', onclick: () => window.print() }, icon('printer', 18), 'Drucken / Als PDF speichern'),
      h('button', { class: 'btn light', onclick: () => (history.length > 1 ? history.back() : window.close()) }, 'Schliessen'),
      h('span', { class: 'small muted', style: { alignSelf: 'center' } }, 'Tipp: Im Druckdialog «Als PDF speichern» wählen, dann kann das PDF z. B. in Teams abgelegt werden.')),
    keys.map(mk => {
      const md = months.get(mk);
      const used = drivers.filter(dr => (dr.active !== false) || md.some(x => cells.has(key(x.date, dr.id))));
      const [y, m] = mk.split('-').map(Number);
      return h('section', { class: 'print-page' },
        h('div', { class: 'ph' },
          h('div', { class: 'row', style: { gap: '14px', alignItems: 'flex-end' } }, brand(), h('h1', {}, `Einsatzplan ${MONTHS[m - 1]} ${y}`)),
          h('div', { class: 'small' }, version)),
        planTable({ days: md, drivers: used, cells, print: true, compact: true }),
        legend(),
        h('div', { class: 'small muted', style: { marginTop: '4px' } }, 'Einsatz jeweils 11–13 Uhr · Fragen: Tim Wehrli 076 366 01 61 · Spitex 061 425 98 00'));
    })));
}
