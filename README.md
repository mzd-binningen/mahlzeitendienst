# MZD Einsatzplan – Mahlzeitendienst Binningen

Online-Einsatzplanung für die freiwilligen Fahrerinnen und Fahrer des Mahlzeitendienstes der Spitex ABS (Binningen).

## Rollen

| Rolle | Zugang | Kann |
|---|---|---|
| **Fahrerinnen & Fahrer** | Startseite → Namen antippen → 4-stelliger PIN | Verfügbarkeit eintragen, veröffentlichte Pläne ansehen, eigene nächste Einsätze, Abmelden/Zusatzfahrt beantragen, Einsätze als Kalendereintrag (11–13 Uhr) laden, PIN ändern |
| **Zentrale Dienste** (Spitex) | `#/admin` mit E-Mail + Passwort | Perioden eröffnen, Pläne bearbeiten und veröffentlichen, Soll pro Tag (3/4) setzen, Anfragen bestätigen, PIN zurücksetzen, Abrechnung |
| **Admin** (Tim) | `#/admin` | alles, dazu Fahrer verwalten, Perioden löschen, Zugänge und Einstellungen |

## Ablauf einer Periode

1. **Entwurf** – Periode (meist 2 Monate) eröffnen. Wochenenden und Feiertage BL sind automatisch «kein Dienst».
2. **Offen zum Eintragen** – Fahrer tragen pro Tag ein: *Fahren* · *Ersatz* · *Nein*. Telefonische Meldungen kann das Büro unter «Verfügbarkeit» erfassen.
3. **In Planung** – Eintragen geschlossen. «Vorschlag erstellen» verteilt die Einsätze fair; danach von Hand anpassen.
4. **Veröffentlicht** – alle sehen den Plan. Jede spätere Änderung ist sofort sichtbar und wird protokolliert («Version vom …»). Druckansicht ersetzt das bisherige PDF.

Codes wie im bisherigen Excel: `1` Einsatz · `E` Ersatz · `F` abwesend · `K` krank · `S` Tim Studium · `WK` · `P` provisorisch · `B` Bonustour · `H` Homeoffice.

## Technik

- Statische Seite (HTML/CSS/JavaScript ohne Build-Schritt), gehostet auf GitHub Pages.
- Daten in Supabase (Postgres, Region Zürich). `supabase/migrations/001_schema.sql` enthält Tabellen, Sicherheitsregeln und alle Funktionen.
- **Datenschutz:** Von den Fahrerinnen und Fahrern speichert das Tool nur den Vornamen (Name im Plan) und für die Abrechnung den Nachnamen – keine Adressen, Telefonnummern oder E-Mails. Alle Tabellen sind per Row Level Security gesperrt. Der Browser kann nur freigegebene Funktionen aufrufen, die selbst prüfen, wer fragt (Fahrer-Sitzung mit PIN bzw. bestätigter Spitex-Zugang). PINs und Sitzungen sind nur als Hash gespeichert. Bankverbindungen sind nicht im System.
- Personendaten (Startdaten, PIN-Liste) liegen **nicht** in diesem Repository (`private/` ist ausgeschlossen).
- `js/config.js` enthält nur die öffentliche Projekt-URL und den «publishable key».

## Lokal testen

`test/` enthält einen Nachbau der benötigten Supabase-Teile für Postgres und einen Playwright-Durchlauf aller Rollen.

## Update veröffentlichen
Vor jedem Commit `python3 scripts/version.py` ausführen. Das setzt eine neue Versionsnummer in `index.html`, damit alle sofort die neue Version bekommen.
