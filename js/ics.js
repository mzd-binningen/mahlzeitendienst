// Kalenderdatei (.ics) für eigene Einsätze, 11–13 Uhr Schweizer Zeit

const VTZ = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Zurich',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:MESZ', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:MEZ', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];

function esc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
function fold(line) {
  const out = []; let s = line;
  while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
  out.push(s); return out.join('\r\n');
}
function hm(t, fallback) { return String(t || fallback).replace(':', '').padEnd(4, '0') + '00'; }

export function buildIcs(events, settings = {}) {
  const start = hm(settings.event_start, '11:00');
  const end = hm(settings.event_end, '13:00');
  const loc = settings.event_location || 'Mahlzeitendienst Binningen';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MZD Binningen//Einsatzplan//DE', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:Mahlzeitendienst', ...VTZ];
  for (const ev of events) {
    const day = ev.date.replace(/-/g, '');
    const desc = ev.others && ev.others.length ? `Mit: ${ev.others.join(', ')}` : 'Fahreinsatz Mahlzeitendienst';
    lines.push('BEGIN:VEVENT',
      `UID:mzd-${day}-${ev.driverId}@mzd-binningen`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Europe/Zurich:${day}T${start}`,
      `DTEND;TZID=Europe/Zurich:${day}T${end}`,
      `SUMMARY:${esc('Mahlzeitendienst – Fahreinsatz')}`,
      `DESCRIPTION:${esc(desc)}`,
      `LOCATION:${esc(loc)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Mahlzeitendienst', 'TRIGGER:-PT1H', 'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadIcs(filename, text) {
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
