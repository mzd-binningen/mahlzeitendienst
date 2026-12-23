"""End-to-End-Test gegen den lokalen Mock-Server (nur lokal)."""
import json, sys, random, time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8787/'
OUT = Path('/home/claude/tools/shots'); OUT.mkdir(exist_ok=True)
PINS = json.loads(Path('/home/claude/mzd/private/pins.json').read_text())
errors = []

def shot(page, name):
    page.screenshot(path=str(OUT / f'{name}.png'), full_page=True)

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- Admin: Periode eröffnen ----------
    ctx = b.new_context(viewport={'width': 1400, 'height': 900}, accept_downloads=True)
    page = ctx.new_page()
    page.on('console', lambda m: m.type == 'error' and errors.append('admin: ' + m.text))
    page.on('pageerror', lambda e: errors.append('admin pageerror: ' + str(e)))
    page.goto(BASE + '#/admin')
    page.fill('input[type=email]', 'mzdplus@spitex-abs.ch')
    page.fill('input[type=password]', 'test-pass-123')
    page.click('button[type=submit]')
    page.wait_for_selector('text=Perioden')
    shot(page, '01-admin-dashboard')
    page.click('text=Neue Periode eröffnen')
    page.wait_for_selector('.modal')
    shot(page, '02-new-period')
    page.click('.modal button.primary')
    page.wait_for_selector('.stepper')
    page.wait_for_timeout(500)
    shot(page, '03-period-entwurf')
    page.click('text=Für Eintragungen öffnen')
    page.click('.modal button.primary')
    page.wait_for_selector('text=Die Umfrage ist offen')
    period_url = page.url
    period_id = period_url.split('/periode/')[1].split('/')[0]
    print('period', period_id)

    # ---------- Fahrer Erich (Handy) ----------
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True)
    dp = m.new_page()
    dp.on('console', lambda m_: m_.type == 'error' and errors.append('driver: ' + m_.text))
    dp.on('pageerror', lambda e: errors.append('driver pageerror: ' + str(e)))
    dp.goto(BASE)
    dp.wait_for_selector('.name-tile')
    shot(dp, '10-names')
    dp.click('.name-tile:has-text("Erich")')
    dp.wait_for_selector('.pin-pad')
    # falscher PIN
    for c in '0000' if PINS['Erich'] != '0000' else '1111':
        dp.click(f'.pin-pad button:text-is("{c}")')
    dp.wait_for_selector('text=PIN stimmt nicht')
    shot(dp, '11-pin-wrong')
    for c in PINS['Erich']:
        dp.click(f'.pin-pad button:text-is("{c}")')
    dp.wait_for_selector('text=Hallo Erich')
    dp.wait_for_selector('text=Bitte eintragen')
    shot(dp, '12-home')
    dp.click('a.todo:has-text("bitte eintragen")')
    dp.wait_for_selector('.wish-row')
    shot(dp, '13-form-empty')
    dp.click('summary:has-text("Schnell ausfüllen")')
    for wd in ['Montag', 'Mittwoch', 'Freitag']:
        dp.click(f'.chip:text-is("{wd}")')
    dp.click('button:text-is("Übernehmen")')
    # Ferien eintragen
    dp.fill('details input[type=date] >> nth=0', '2027-02-08')
    dp.fill('details input[type=date] >> nth=1', '2027-02-12')
    dp.click('text=Als abwesend eintragen')
    # einzelner Tag auf Ersatz
    dp.locator('.wish-row').nth(1).locator('button[data-v=ersatz]').click()
    dp.click('summary:has-text("Schnell ausfüllen")')
    shot(dp, '14-form-filled')
    dp.click('.sticky-save button')
    dp.wait_for_selector('text=Hallo Erich')
    dp.wait_for_selector('text=Eingetragen')
    shot(dp, '15-home-after')

    # ---------- weitere Fahrer per API ----------
    import urllib.request
    def rpc(fn, args):
        req = urllib.request.Request(BASE + 'rest/v1/rpc/' + fn, data=json.dumps(args).encode(), headers={'content-type': 'application/json'})
        return json.loads(urllib.request.urlopen(req).read())
    names = rpc('d_names', {})
    random.seed(4)
    for n in names:
        if n['display_name'] in ('Erich', 'Tim', 'Pascale', 'Lillo'):
            continue
        s = rpc('d_login', {'p_driver': n['id'], 'p_pin': PINS[n['display_name']]})
        form = rpc('d_form', {'p_token': s['token'], 'p_period': period_id})
        items = []
        for dd in form['days']:
            if dd['closed']: continue
            r = random.random()
            items.append({'date': dd['date'], 'wish': 'kann' if r < .45 else 'ersatz' if r < .6 else 'nicht'})
        rpc('d_save_form', {'p_token': s['token'], 'p_period': period_id, 'p_items': items})

    # ---------- Admin: planen & veröffentlichen ----------
    page.reload()
    page.wait_for_selector('table.plan')
    shot(page, '20-admin-wishes')
    page.click('text=Eintragen schliessen & planen')
    page.click('.modal button.primary')
    page.wait_for_selector('text=Vorschlag erstellen')
    page.click('text=Vorschlag erstellen')
    page.wait_for_selector('.modal')
    print('Vorschlag:', page.inner_text('.modal p'))
    page.click('.modal button.primary')
    page.wait_for_timeout(1200)
    shot(page, '21-admin-plan')
    # Zelle per Popover ändern
    cell = page.locator('td.cell').nth(5)
    cell.click()
    page.wait_for_selector('.pop')
    shot(page, '22-pop')
    page.click('.pop button:text-is("K Krank")')
    page.wait_for_timeout(800)
    # Tastatur
    page.locator('td.cell').nth(6).focus()
    page.keyboard.press('1')
    page.wait_for_timeout(800)
    # Tag bearbeiten
    page.locator('td.sum button').first.click()
    page.wait_for_selector('.modal')
    page.click('.modal .chip:text-is("3")')
    page.click('.modal button.primary')
    page.wait_for_timeout(800)
    page.click('text=Plan veröffentlichen')
    page.wait_for_selector('.pub-months'); page.click('.modal button.green')
    page.wait_for_selector('text=Dieser Plan ist veröffentlicht')
    shot(page, '23-published')

    # ---------- Fahrer: Plan ansehen, Anfrage ----------
    dp.reload()
    dp.wait_for_selector('text=Hallo Erich')
    shot(dp, '30-home-published')
    dp.click('a:has-text("Einsatzplan")')
    dp.wait_for_selector('.dayplan')
    shot(dp, '31-plan-list')
    dp.click('.view-toggle button:text-is("Tabelle")')
    dp.wait_for_selector('table.plan')
    shot(dp, '32-plan-table')
    dp.click('.tabbar a:has-text("Einsätze")')
    dp.wait_for_selector('.card.hero')
    with dp.expect_download() as dl:
        dp.click('.card.hero button:has-text("Kalender")')
    ics = Path(dl.value.path()).read_text()
    assert 'DTSTART;TZID=Europe/Zurich' in ics and 'T110000' in ics, ics[:400]
    print('ICS ok', ics.count('BEGIN:VEVENT'), 'Termin(e)')
    dp.click('.card.hero button:has-text("Ich kann nicht")')
    dp.wait_for_selector('.modal')
    dp.click('.modal .chip:text-is("Krank")')
    dp.fill('.modal textarea', 'Grippe, sorry!')
    shot(dp, '33-request-modal')
    dp.click('.modal button.primary')
    dp.wait_for_selector('text=Anfrage offen')
    shot(dp, '34-home-request')
    dp.click('a:has-text("Konto")')
    dp.wait_for_selector('text=PIN ändern')
    shot(dp, '35-konto')

    # ---------- Admin: Anfrage bestätigen ----------
    page.goto(BASE + '#/admin/anfragen')
    page.wait_for_selector('.req-card')
    shot(page, '40-requests')
    page.click('.req-card button:has-text("Bestätigen")')
    page.wait_for_selector('text=Keine offenen Anfragen')
    page.goto(BASE + '#/admin/fahrer')
    page.wait_for_selector('table.tbl')
    shot(page, '41-drivers')
    page.goto(BASE + '#/admin/abrechnung/2026')
    page.wait_for_selector('table.tbl')
    shot(page, '42-billing')
    with page.expect_download() as dl:
        page.click('button:has-text("Excel")')
    print('xlsx', dl.value.suggested_filename)
    page.goto(BASE + '#/admin/einstellungen')
    page.wait_for_selector('text=Zugänge')
    shot(page, '43-settings')
    page.goto(BASE + '#/admin')
    page.wait_for_selector('text=Perioden')
    shot(page, '44-dashboard-after')
    page.goto(BASE + f'#/druck/{period_id}/2027-01')
    page.wait_for_selector('.sheet')
    shot(page, '45-print')
    page.emulate_media(media='print')
    page.pdf(path=str(OUT / 'print.pdf'), landscape=True, format='A4', print_background=True)

    dp.goto(BASE + '#/home'); dp.wait_for_selector('text=bestätigt')
    shot(dp, '36-home-confirmed')
    b.close()

print('ERRORS:', errors if errors else 'keine')
