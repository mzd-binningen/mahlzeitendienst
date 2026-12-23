"""Profilbild: hochladen, in Plan/Startseite/Büro sehen, nicht auf der Namensliste, entfernen"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787/'; OUT=Path('/home/claude/tools/shots7'); OUT.mkdir(exist_ok=True)
PINS=json.loads(Path('/home/claude/mzd/private/pins.json').read_text()); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    c=b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, device_scale_factor=2); d=c.new_page()
    d.on('pageerror', lambda e: errs.append(str(e)))
    d.goto(BASE); d.wait_for_selector('.name-tile'); d.click('.name-tile:has-text("Erich")')
    for ch in PINS['Erich']: d.click(f'.pin-pad button:text-is("{ch}")')
    d.wait_for_selector('h1.d-hello')
    d.goto(BASE+'#/konto'); d.wait_for_selector('.av-edit button')
    with d.expect_file_chooser() as fc: d.click('.av-edit button:has-text("Foto wählen")')
    fc.value.set_files('/tmp/testfoto.jpg')
    d.wait_for_selector('.av-edit .has-img img'); d.wait_for_timeout(300); d.screenshot(path=str(OUT/'konto.png'))
    size=d.evaluate("document.querySelector('.av-edit img').src.length"); print('Bildgrösse (Zeichen):', size)
    d.goto(BASE+'#/home'); d.wait_for_selector('h1.d-hello.with-av img'); d.screenshot(path=str(OUT/'home.png')); print('Startseite mit Bild: ok')
    d.goto(BASE+'#/plan'); d.wait_for_selector('.dayplan'); d.click('.view-toggle button:text-is("Tabelle")'); d.wait_for_selector('table.plan thead .av.has-img img')
    d.screenshot(path=str(OUT/'plan.png')); print('Plantabelle mit Bild: ok')
    # Namensliste ohne Bilder
    n=b.new_context(viewport={'width':390,'height':844}).new_page(); n.goto(BASE); n.wait_for_selector('.name-tile')
    print('Bilder auf Namensliste:', n.locator('.name-tile img').count())
    # Büro
    a=b.new_context(viewport={'width':1440,'height':900}).new_page(); a.on('pageerror', lambda e: errs.append('a '+str(e)))
    a.goto(BASE+'#/admin'); a.fill('input[type=email]','mzdplus@spitex-abs.ch'); a.fill('input[type=password]','test-pass-123'); a.click('button[type=submit]')
    a.wait_for_selector('text=Perioden'); a.goto(BASE+'#/admin/fahrer'); a.wait_for_selector('tr:has-text("Erich") .has-img img'); a.screenshot(path=str(OUT/'admin-fahrer.png'))
    a.goto(BASE+'#/admin/nachrichten'); a.wait_for_selector('.thread .has-img img'); print('Büro sieht Bild in Fahrerliste und Nachrichten: ok')
    a.goto(BASE+'#/admin/fahrer'); a.wait_for_selector('button:has-text("Bild entfernen")'); a.click('button:has-text("Bild entfernen")'); a.click('.modal button.primary, .modal button.danger')
    a.wait_for_timeout(800); print('Nach Entfernen durch Büro:', a.locator('tr:has-text("Erich") .has-img').count())
    b.close()
print('ERRORS', errs or 'keine')
