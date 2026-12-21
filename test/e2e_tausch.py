"""Tausch, Ferien, Erinnerung im Browser"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787/'; OUT=Path('/home/claude/tools/shots5'); OUT.mkdir(exist_ok=True)
PINS=json.loads(Path('/home/claude/mzd/private/pins.json').read_text()); errs=[]
def login(page, name):
    page.goto(BASE); page.wait_for_selector('.name-tile'); page.click(f'.name-tile:has-text("{name}")')
    for ch in PINS[name]: page.click(f'.pin-pad button:text-is("{ch}")')
    page.wait_for_selector('h1.d-hello')
with sync_playwright() as p:
    b=p.chromium.launch()
    def phone(name):
        c=b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True); pg=c.new_page()
        pg.on('pageerror', lambda e: errs.append(name+': '+str(e))); login(pg, name); return pg
    e=phone('Erich')
    e.wait_for_selector('.card.hero'); e.click('.card.hero button:has-text("Ich kann nicht")')
    e.wait_for_selector('.how-box'); e.screenshot(path=str(OUT/'1-abgeben.png'))
    e.click('.how[data-v=tausch]'); e.fill('.modal textarea', 'Arzttermin'); e.click('.modal button:has-text("Einsatz anbieten")')
    e.wait_for_selector('.card.hero .pill:has-text("abgegeben")'); print('Erich: Einsatz abgegeben')
    c=phone('Christina'); c.wait_for_selector('.card.swaps'); c.screenshot(path=str(OUT/'2-uebernehmen.png'))
    c.click('.card.swaps button:has-text("Ich übernehme")'); c.click('.modal button.primary'); c.wait_for_selector('text=wartet aufs Büro'); print('Christina übernimmt')
    e.reload(); e.wait_for_selector('.card.hero .pill:has-text("Christina übernimmt")'); print('Erich sieht: Christina übernimmt')
    # Ferien
    m=phone('Margrit'); m.wait_for_selector('text=Meine Ferien'); m.click('.card:has-text("Meine Ferien") button:has-text("Eintragen")')
    m.wait_for_selector('.modal input[type=date]')
    first = m.evaluate("[...document.querySelectorAll('.card.hero .big-date')].map(x=>x.textContent)[0]")
    nxt = m.evaluate("(async()=>{const r=await import('./js/api.js');const h=await r.driver.call('d_home');return h.next[0].date})()")
    from datetime import date, timedelta
    end=(date.fromisoformat(nxt)+timedelta(days=9)).isoformat()
    m.fill('.modal input[type=date] >> nth=0', nxt); m.fill('.modal input[type=date] >> nth=1', end); m.fill('.modal input[type=text]', 'Ferien Tessin')
    m.screenshot(path=str(OUT/'3-ferien-modal.png'))
    m.click('.modal button:has-text("Eintragen")'); m.wait_for_selector('text=Ferien eingetragen'); m.screenshot(path=str(OUT/'4-ferien-konflikt.png'))
    m.click('.modal button:has-text("Verstanden")'); m.wait_for_selector('.card:has-text("Meine Ferien") li'); m.wait_for_timeout(300)
    m.evaluate("document.querySelector('.card:has(h2)').scrollIntoView()"); m.screenshot(path=str(OUT/'5-home-margrit.png'), full_page=True)
    # Admin
    a=b.new_context(viewport={'width':1440,'height':950}).new_page(); a.on('pageerror', lambda x: errs.append('admin: '+str(x)))
    a.goto(BASE+'#/admin'); a.fill('input[type=email]','mzdplus@spitex-abs.ch'); a.fill('input[type=password]','test-pass-123'); a.click('button[type=submit]')
    a.wait_for_selector('text=Grüezi'); a.wait_for_timeout(400); a.screenshot(path=str(OUT/'6-dashboard.png'))
    a.goto(BASE+'#/admin/anfragen'); a.wait_for_selector('text=Tausch bestätigen'); a.screenshot(path=str(OUT/'7-anfragen.png'), full_page=True)
    a.click('button:has-text("Tausch bestätigen")'); a.wait_for_selector('text=Tausch bestätigt'); print('Admin bestätigt Tausch')
    a.goto(BASE+'#/admin/fahrer'); a.wait_for_selector('button:has-text("Ferien")'); a.click('tr:has-text("Margrit") button:has-text("Ferien")')
    a.wait_for_selector('.modal li'); a.screenshot(path=str(OUT/'8-admin-ferien.png'))
    a.keyboard.press('Escape')
    e.reload(); e.wait_for_selector('h1.d-hello'); e.wait_for_timeout(500)
    print('Erich Änderungen:', e.locator('.card:has-text("Änderungen an deinen Einsätzen") li').count())
    c.reload(); c.wait_for_selector('.card.hero'); print('Christina nächster Einsatz:', c.locator('.card.hero .big-date').text_content())
    b.close()
print('ERRORS:', errs or 'keine')
