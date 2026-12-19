"""Erzeugt private/seed.sql aus den bisherigen Excel-Listen.

Aufruf: python3 -I scripts/build_seed.py <Einsatzplan.xlsx> <Fahrerliste.xlsx> <ausgabe-ordner> [seed_config.json]
(Zuordnung der Namen steht in der privaten Datei seed_config.json, nicht im Repository.)

- Fahrerinnen und Fahrer mit Kontaktangaben (ohne IBAN)
- alle Monate 2026 als veröffentlichte 2-Monats-Perioden
- zufällige Start-PINs (Liste als CSV für Tim)

Die Ausgabe enthält Personendaten und gehört NICHT ins öffentliche Repository.
"""
import csv, datetime, json, re, secrets, sys, uuid
from pathlib import Path
import openpyxl

plan_xlsx, drivers_xlsx, out_dir = sys.argv[1], sys.argv[2], Path(sys.argv[3])
out_dir.mkdir(parents=True, exist_ok=True)

# Reihenfolge wie im Excel; Spaltenname -> Anzeigename
cfg = json.loads(Path(sys.argv[4] if len(sys.argv) > 4 else out_dir / 'seed_config.json').read_text(encoding='utf-8'))
ORDER, ALIAS, NOTES = cfg['order'], cfg['alias'], cfg['notes']
CONTACT_KEY = {k: tuple(v) for k, v in cfg['contact_key'].items()}
NOT_BILLABLE = set(cfg['not_billable'])
CODES = {"1", "E", "F", "K", "S", "WK", "P", "B", "H"}
MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober",
          "November", "Dezember"]


def clean(v):
    if v is None:
        return None
    v = str(v).strip()
    return None if v in ("", "-") else v


def q(v):
    if v is None:
        return "null"
    return "'" + str(v).replace("'", "''") + "'"


# ---------- Kontakte ----------
wb = openpyxl.load_workbook(drivers_xlsx)
ws = wb.active
contacts = {}
for r in range(5, ws.max_row + 1):
    first, last = clean(ws.cell(r, 3).value), clean(ws.cell(r, 4).value)
    if not first or not last:
        continue
    contacts.setdefault((first, last), []).append({
        "salutation": clean(ws.cell(r, 2).value), "street": clean(ws.cell(r, 5).value),
        "zip_city": clean(ws.cell(r, 6).value), "phone": clean(ws.cell(r, 7).value),
        "email": clean(ws.cell(r, 8).value), "mobile": clean(ws.cell(r, 9).value),
        "note": clean(ws.cell(r, 10).value)})

drivers = {}
for i, name in enumerate(ORDER):
    first, last = CONTACT_KEY[name]
    c = (contacts.get((first, last)) or [{}])[0]
    mobile = c.get("mobile")
    if mobile and not re.search(r"\d{3}", mobile):  # «Stv. 1 MZD» o. ä. ist keine Nummer
        mobile = None
    note = NOTES.get(name)
    if name == "Slav & Tanja" and c.get("note"):
        note = "Tanja: " + c["note"].split("(")[0].strip()
    drivers[name] = {"id": str(uuid.uuid4()), "display_name": name, "salutation": c.get("salutation"),
                     "first_name": first, "last_name": last, "street": c.get("street"), "zip_city": c.get("zip_city"),
                     "phone": c.get("phone"), "mobile": mobile, "email": c.get("email"), "note": note,
                     "billable": name not in NOT_BILLABLE, "sort_order": (i + 1) * 10,
                     "pin": f"{secrets.randbelow(10000):04d}"}

# ---------- Pläne ----------
wb = openpyxl.load_workbook(plan_xlsx)
days, entries, versions = {}, {}, {}
for mi, mname in enumerate(MONTHS, start=1):
    ws = wb[mname]
    colname, soll_col = {}, None
    for col in range(3, ws.max_column + 1):
        for row in (3, 5):
            v = clean(ws.cell(row, col).value)
            if not v:
                continue
            v = v.replace("*", "").strip()
            if v == "soll":
                soll_col = col
            v = ALIAS.get(v, v)
            if v in drivers:
                colname[col] = v
    for r in range(1, 3):
        for col in range(1, ws.max_column + 1):
            v = ws.cell(r, col).value
            if isinstance(v, str) and v.startswith("Version"):
                m = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})", v)
                if m:
                    y = int(m.group(3)); y = y + 2000 if y < 100 else y
                    versions[mi] = datetime.date(y, int(m.group(2)), int(m.group(1)))
    for r in range(6, 40):
        d = ws.cell(r, 2).value
        if not isinstance(d, datetime.datetime):
            continue
        d = d.date()
        note = clean(ws.cell(r, 3).value)
        note = note if note and not note.isdigit() and note not in CODES else None
        soll = ws.cell(r, soll_col).value if soll_col else None
        weekend = d.isoweekday() >= 6
        closed = weekend or (note is not None and soll is None)
        if weekend and not note:
            note = "Wochenende"
        days[d] = {"required": int(soll) if isinstance(soll, (int, float)) else 4, "closed": closed, "note": note}
        for col, name in colname.items():
            v = clean(ws.cell(r, col).value)
            if v is None:
                continue
            v = str(v).upper().replace(".0", "")
            if v in CODES and not closed:
                entries[(drivers[name]["id"], d)] = v

# ---------- SQL ----------
out = ["-- Startdaten MZD Binningen (aus Excel erzeugt). Enthält Personendaten!", "begin;"]
for dv in drivers.values():
    out.append(
        "insert into public.drivers(id, display_name, salutation, first_name, last_name, street, zip_city, phone, mobile, "
        "email, note, billable, sort_order, pin_hash) values (" + ", ".join([
            q(dv["id"]), q(dv["display_name"]), q(dv["salutation"]), q(dv["first_name"]), q(dv["last_name"]),
            q(dv["street"]), q(dv["zip_city"]), q(dv["phone"]), q(dv["mobile"]), q(dv["email"]), q(dv["note"]),
            "true" if dv["billable"] else "false", str(dv["sort_order"]),
            f"extensions.crypt({q(dv['pin'])}, extensions.gen_salt('bf'))"]) + ");")

for start in range(1, 13, 2):
    pid = str(uuid.uuid4())
    s = datetime.date(2026, start, 1)
    e = datetime.date(2026, start + 2, 1) - datetime.timedelta(days=1) if start < 11 else datetime.date(2026, 12, 31)
    vdate = versions.get(start + 1) or versions.get(start) or e
    out.append(f"insert into public.periods(id, title, start_date, end_date, status, version, published_at, changed_at) "
               f"values ({q(pid)}, {q(MONTHS[start-1] + ' – ' + MONTHS[start] + ' 2026')}, '{s}', '{e}', 'veroeffentlicht', 1, "
               f"'{vdate} 12:00+01', '{vdate} 12:00+01');")
    d = s
    while d <= e:
        info = days.get(d, {"required": 4, "closed": d.isoweekday() >= 6, "note": "Wochenende" if d.isoweekday() >= 6 else None})
        out.append(f"insert into public.days(date, period_id, required, closed, note) values ('{d}', {q(pid)}, "
                   f"{info['required']}, {'true' if info['closed'] else 'false'}, {q(info['note'])});")
        d += datetime.timedelta(days=1)

rows = [f"({q(did)}, '{d}', {q(code)})" for (did, d), code in sorted(entries.items(), key=lambda x: x[0][1])]
for i in range(0, len(rows), 400):
    out.append("insert into public.entries(driver_id, date, plan) values\n" + ",\n".join(rows[i:i+400]) + ";")

# Zugänge für Zentrale Dienste & Admin (Registrierung mit genau dieser Adresse)
invites = cfg['invites']
for em, nm, role in invites:
    out.append(f"insert into public.staff_invites(email, name, role) values ({q(em)}, {q(nm)}, {q(role)}) on conflict do nothing;")
out.append("commit;")
(out_dir / "seed.sql").write_text("\n".join(out) + "\n", encoding="utf-8")

with open(out_dir / "start-pins.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["Name im Plan", "Vorname", "Nachname", "Start-PIN"])
    for dv in drivers.values():
        w.writerow([dv["display_name"], dv["first_name"], dv["last_name"], dv["pin"]])
(out_dir / "pins.json").write_text(json.dumps({dv["display_name"]: dv["pin"] for dv in drivers.values()}, ensure_ascii=False))

print(f"{len(drivers)} Fahrer, {len(days)} Tage, {len(entries)} Einträge, Versionen: {versions}")

# ---------- Kompakte Variante (für die Übertragung in Supabase) ----------
order_ids = [dv["id"] for dv in sorted(drivers.values(), key=lambda x: x["sort_order"])]
code1 = {"WK": "W"}
c = ["-- Startdaten kompakt. Enthält Personendaten!", "begin;"]
c += [l for l in out if l.startswith("insert into public.drivers")]
pids = {}
for start in range(1, 13, 2):
    s = datetime.date(2026, start, 1)
    e = datetime.date(2026, start + 2, 1) - datetime.timedelta(days=1) if start < 11 else datetime.date(2026, 12, 31)
    vdate = versions.get(start + 1) or versions.get(start) or e
    c.append(f"insert into public.periods(title, start_date, end_date, status, version, published_at, changed_at) values "
             f"({q(MONTHS[start-1] + ' – ' + MONTHS[start] + ' 2026')}, '{s}', '{e}', 'veroeffentlicht', 1, '{vdate} 12:00+01', '{vdate} 12:00+01');")
c.append("insert into public.days(date, period_id, required, closed, note) select g::date, "
         "(select id from public.periods p where g::date between p.start_date and p.end_date), 4, "
         "extract(isodow from g) >= 6, case when extract(isodow from g) >= 6 then 'Wochenende' end "
         "from generate_series('2026-01-01'::date, '2026-12-31'::date, interval '1 day') g;")
ov = []
for dd, info in sorted(days.items()):
    wk = dd.isoweekday() >= 6
    if info["closed"] != wk or (info["note"] or None) != ("Wochenende" if wk else None) or info["required"] != 4:
        ov.append(f"('{dd}',{info['required']},{'true' if info['closed'] else 'false'},{q(info['note'])})")
if ov:
    c.append("update public.days d set required = v.r, closed = v.c, note = v.n from (values " + ",".join(ov) +
             ") v(dt, r, c, n) where d.date = v.dt::date;")
rowsc = []
for dd in sorted(days):
    s = "".join(code1.get(entries.get((i, dd)), entries.get((i, dd)) or ".") for i in order_ids)
    if s.strip("."):
        rowsc.append(f"('{dd}','{s}')")
c.append("insert into public.entries(driver_id, date, plan) select d.id, x.dt::date, "
         "case substr(x.s, d.rn::int, 1) when 'W' then 'WK' else substr(x.s, d.rn::int, 1) end "
         "from (values " + ",\n".join(rowsc) + ") x(dt, s) "
         "cross join (select id, row_number() over (order by sort_order) rn from public.drivers) d "
         "where substr(x.s, d.rn::int, 1) <> '.';")
c += [l for l in out if l.startswith("insert into public.staff_invites")]
c.append("commit;")
(out_dir / "seed_compact.sql").write_text("\n".join(c) + "\n", encoding="utf-8")
print("kompakt:", len("\n".join(c)), "Zeichen")
