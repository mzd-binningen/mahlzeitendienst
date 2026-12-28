// Druckansicht: pro Monat ein sauberes A4-Querformat (297 × 210 mm)
import { h, mount, errText, fmtStamp, d, WD, MONTHS, weekNo, brand, pageSize, toast } from './ui.js';
import { icon } from './icons.js';
import { driver } from './api.js';
import { staffPrintData } from './staff.js';
import { key, monthsOf } from './plan-table.js';

const TABLE_H = 162;     // mm für die Tabelle (Rest der 190 mm: Kopf und Fusszeile)

export async function viewPrint(periodId, month) {
  pageSize('landscape-print');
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
  const draft = period.status && period.status !== 'veroeffentlicht';
  const version = draft ? ({ entwurf: 'Entwurf', offen: 'Entwurf – Umfrage offen', planung: 'Entwurf – in Planung' })[period.status]
    : `Version vom ${fmtStamp(period.changed_at || period.published_at)}`;
  document.title = `Einsatzplan ${period.title}`;

  const sheets = keys.map(mk => sheet(mk, months.get(mk), drivers, cells, version, draft));
  const stage = h('div', { class: 'sheet-stage' }, sheets);
  mount(h('div', { class: 'print-view' },
    h('div', { class: 'print-bar no-print' },
      h('button', { class: 'btn', onclick: e => downloadPdf(e.currentTarget, stage, fileName(period.title, keys)) }, icon('download', 18), 'PDF herunterladen'),
      h('button', { class: 'btn light', onclick: () => window.print() }, icon('printer', 18), 'Drucken'),
      h('button', { class: 'btn light', onclick: () => (history.length > 1 ? history.back() : window.close()) }, 'Schliessen'),
      h('span', { class: 'small muted' }, `${sheets.length} Seite${sheets.length > 1 ? 'n' : ''} · A4 quer · «PDF herunterladen» ergibt immer ein PDF im Querformat, z. B. für Teams. Beim Drucken im Druckdialog «Querformat» wählen, falls der Drucker es nicht selbst tut.`)),
    stage));
  // Bildschirmvorschau: Blätter auf Fensterbreite verkleinern
  const fit = () => {
    const sheetPx = 297 * 96 / 25.4;
    stage.style.setProperty('--s', Math.min(1, (stage.clientWidth - 24) / sheetPx));
  };
  fit(); window.addEventListener('resize', fit);
  stage._fit = fit;
}

function fileName(title, keys) {
  const t = keys.length === 1 ? (() => { const [y, m] = keys[0].split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; })() : title;
  return 'MZD-Einsatzplan-' + String(t).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') + '.pdf';
}

const loadScript = src => new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Laden fehlgeschlagen')); document.head.append(s);
});

// Echtes PDF im Querformat, unabhängig vom Browser und Drucker
async function downloadPdf(btn, stage, name) {
  const label = btn.innerHTML;
  btn.disabled = true; btn.textContent = 'PDF wird erstellt …';
  try {
    if (!window.jspdf) await loadScript('vendor/jspdf.umd.min.js');
    if (!window.html2canvas) await loadScript('vendor/html2canvas.min.js');
    const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    stage.style.setProperty('--s', 1);
    stage.classList.add('pdf-capture');
    const sheets = [...stage.querySelectorAll('.sheet')];
    for (let i = 0; i < sheets.length; i++) {
      const canvas = await window.html2canvas(sheets[i], { scale: 3, backgroundColor: '#ffffff', logging: false, useCORS: true });
      if (i) pdf.addPage('a4', 'landscape');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    }
    pdf.save(name);
  } catch (e) {
    toast('Das PDF konnte nicht erstellt werden. Bitte «Drucken» verwenden und «Querformat» wählen.', true);
    console.error(e);
  } finally {
    stage.classList.remove('pdf-capture');
    stage._fit && stage._fit();
    btn.disabled = false; btn.innerHTML = label;
  }
}

function sheet(mk, monthDays, drivers, cells, version, draft) {
  const [y, m] = mk.split('-').map(Number);
  // Nur Werktage und Feiertage; Wochenenden fallen weg
  const days = monthDays.filter(x => !(x.closed && (!x.note || x.note === 'Wochenende')));
  const used = drivers.filter(dr => dr.active !== false || days.some(x => cells.has(key(x.date, dr.id))));

  const rows = [];
  let lastWk = null;
  for (const day of days) {
    const wk = weekNo(day.date);
    if (wk !== lastWk) { rows.push({ type: 'week', wk, date: day.date }); lastWk = wk; }
    rows.push({ type: day.closed ? 'closed' : 'day', day });
  }
  // Zeilenhöhe so wählen, dass die Tabelle die Seite füllt
  const units = rows.reduce((s, r) => s + (r.type === 'week' ? .62 : r.type === 'closed' ? .75 : 1), 0) + 1.9 + 1.05;
  const u = Math.max(4.3, Math.min(7.4, TABLE_H / units));
  const fs = Math.max(7.6, Math.min(10, u * 1.42));   // Schriftgrösse in pt

  const colgroup = h('colgroup', {}, h('col', { class: 'c-date' }), used.map(() => h('col')), h('col', { class: 'c-sum' }));
  const thead = h('thead', {}, h('tr', {}, h('th', { class: 'p-date' }, 'Datum'),
    used.map(dr => h('th', {}, h('span', {}, dr.name))), h('th', { class: 'p-sum' }, 'Besetzt')));
  const tbody = h('tbody');
  let zebra = 0;
  for (const r of rows) {
    if (r.type === 'week') {
      const dt = d(r.date); const mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
      const fri = new Date(mon); fri.setDate(mon.getDate() + 4);
      tbody.append(h('tr', { class: 'p-week' }, h('td', { colspan: used.length + 2 },
        h('b', {}, `KW ${r.wk}`), ` · ${mon.getDate()}. ${MONTHS[mon.getMonth()]} – ${fri.getDate()}. ${MONTHS[fri.getMonth()]}`)));
      zebra = 0;
      continue;
    }
    const day = r.day, dt = d(day.date);
    const dateCell = h('td', { class: 'p-date' }, h('b', {}, WD[dt.getDay()]), ` ${dt.getDate()}.${dt.getMonth() + 1}.`);
    if (r.type === 'closed') {
      tbody.append(h('tr', { class: 'p-closed' }, dateCell, h('td', { colspan: used.length + 1 }, day.note || 'kein Dienst')));
      continue;
    }
    let ist = 0;
    const tds = used.map(dr => {
      const c = cells.get(key(day.date, dr.id));
      const p = c && c.p;
      if (p === '1') ist++;
      return h('td', {}, p ? h('span', { class: 'pc pc-' + p }, p) : null);
    });
    const low = ist < day.required;
    tbody.append(h('tr', { class: 'p-day' + (zebra++ % 2 ? ' z' : '') }, dateCell, tds,
      h('td', { class: 'p-sum' + (low ? ' low' : '') }, `${ist}/${day.required}`)));
  }
  const totals = used.map(dr => days.filter(x => !x.closed && (cells.get(key(x.date, dr.id)) || {}).p === '1').length);
  const tfoot = h('tfoot', {}, h('tr', {}, h('td', { class: 'p-date' }, 'Fahrten'),
    totals.map(n => h('td', {}, n || '–')), h('td', { class: 'p-sum' }, totals.reduce((a, b) => a + b, 0))));

  const table = h('table', { class: 'ptable', style: { '--u': u + 'mm', fontSize: fs + 'pt' } }, colgroup, thead, tbody, tfoot);
  const chip = (code, text) => h('span', { class: 'lg' }, h('span', { class: 'pc pc-' + code }, code), text);
  return h('div', { class: 'sheet-box' }, h('section', { class: 'sheet' + (draft ? ' draft' : '') },
    h('header', { class: 'sh-head' },
      brand(),
      h('div', { class: 'sh-title' }, h('div', { class: 'sh-kicker' }, 'Einsatzplan Fahrerinnen & Fahrer'), h('h1', {}, `${MONTHS[m - 1]} ${y}`)),
      h('div', { class: 'sh-meta' }, h('b', {}, version), h('span', {}, 'Einsatz jeweils 11–13 Uhr'))),
    h('div', { class: 'sh-rule' }),
    table,
    h('footer', { class: 'sh-foot' },
      h('div', { class: 'sh-legend' }, chip('1', 'Einsatz'), chip('E', 'Ersatz'), chip('F', 'abwesend'), chip('K', 'krank'), chip('S', 'Tim Studium'), chip('WK', 'Tim WK')),
      h('div', { class: 'sh-contact' }, 'Fragen: Tim Wehrli 076 366 01 61 · Spitex ABS 061 425 98 00'))));
}
