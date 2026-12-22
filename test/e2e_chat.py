"""Nachrichten, offene Tage und Änderungen (läuft nach e2e.py)."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787/'; OUT=Path('/home/claude/tools/shots3'); OUT.mkdir(exist_ok=True)
PINS=json.loads(Path('/home/claude/mzd/private/pins.json').read_text())
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    a=b.new_page(viewport={'width':1400,'height':900}); a.on('pageerror', lambda e: errs.append('admin '+str(e)))
    a.goto(BASE+'#/admin'); a.fill('input[type=email]','mzdplus@spitex-abs.ch'); a.fill('input[type=password]','test-pass-123'); a.click('button[type=submit]')
    a.wait_for_selector('text=Perioden')
    a.click('nav a:has-text("Nachrichten") >> nth=0'); a.wait_for_selector('.thread-list')
    a.click('.thread:has-text("Mitteilung an alle")'); a.wait_for_selector('.chat-input textarea')
    a.fill('.chat-input textarea', 'Liebe Fahrerinnen und Fahrer, ab sofort gibt es den Einsatzplan online. Schöne Festtage!')
    a.click('.chat-input .btn'); a.click('.modal button.primary'); a.wait_for_selector('.bubble.all')
    a.click('.thread:has-text("Erich")'); a.wait_for_selector('.thread-head h2:has-text("Erich")')
    a.fill('.chat-input textarea', 'Hallo Erich, kannst du am 22. Januar einspringen?'); a.click('.chat-input .btn'); a.wait_for_selector('.bubble.mine:has-text("einspringen")')
    a.screenshot(path=str(OUT/'admin-chat.png'))

    m=b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True); d=m.new_page()
    d.on('pageerror', lambda e: errs.append('driver '+str(e)))
    d.goto(BASE); d.click('.name-tile:has-text("Erich")')
    for c in PINS['Erich']: d.click(f'.pin-pad button:text-is("{c}")')
    d.wait_for_selector('a.todo[href="#/nachrichten"]'); d.wait_for_timeout(400)
    assert d.locator('.tab-badge').count()==1
    d.screenshot(path=str(OUT/'driver-home.png'), full_page=True)
    print('Änderungen-Karte:', d.locator('#sec-aenderungen').count(), '· offene Tage:', d.locator('#sec-aushelfen li').count())
    d.click('a.todo[href="#/nachrichten"]'); d.wait_for_selector('.bubble.all')
    d.fill('.chat-input textarea', 'Ja, das geht. Gruss Erich'); d.click('.chat-input .btn'); d.wait_for_selector('.bubble.mine:has-text("Gruss Erich")')
    d.screenshot(path=str(OUT/'driver-chat.png'), full_page=True)
    d.goto(BASE+'#/home'); d.wait_for_selector('.card.hero')
    assert d.locator('a.todo[href="#/nachrichten"]').count()==0 and d.locator('.tab-badge').count()==0
    if d.locator('.open-days button:has-text("Ich kann")').count():
        d.locator('.open-days button:has-text("Ich kann")').first.click(); d.click('.modal button.primary'); d.wait_for_selector('.open-days .pill:has-text("Anfrage gesendet")')
        print('Zusatz-Anfrage über offene Tage: ok')
    a.goto(BASE+'#/admin'); a.wait_for_selector('text=Perioden'); a.wait_for_timeout(300)
    print('Admin-Badge Nachrichten:', a.locator('.s-side .badge').all_inner_texts())
    a.goto(BASE+'#/admin/nachrichten'); a.wait_for_selector('.thread-list'); a.screenshot(path=str(OUT/'admin-list.png'))
    a.set_viewport_size({'width':390,'height':844}); a.goto(BASE+'#/admin/nachrichten'); a.wait_for_selector('.thread-list'); a.screenshot(path=str(OUT/'admin-phone-list.png'))
    b.close()
print('ERRORS:', errs or 'keine')
