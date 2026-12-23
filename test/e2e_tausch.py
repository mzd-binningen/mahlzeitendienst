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
    import subprocess
    sw_date=subprocess.run(['psql','-h','/tmp','-p','5433','-U','postgres','-d','mzd','-tAc',"select date from change_requests where kind='tausch' order by created_at desc limit 1"],capture_output=True,text=True).stdout.strip()
    taker=subprocess.run(['psql','-h','/tmp','-p','5433','-U','postgres','-d','mzd','-tAc',f"select display_name from drivers d where active and display_name in ('Christina','Margrit','Claudine','Dieter','Martin') and not exists (select 1 from entries e where e.driver_id=d.id and e.date='{sw_date}' and e.plan in ('1','K')) order by display_name='Christina' desc limit 1"],capture_output=True,text=True).stdout.strip()
    print('Tausch am', sw_date, '→', taker)
    c=phone(taker); c.wait_for_selector('#sec-aushelfen'); c.screenshot(path=str(OUT/'2-uebernehmen.png'))
    c.click('#sec-aushelfen button:has-text("Übernehmen")'); c.click('.modal button.primary'); c.wait_for_selector('#sec-aushelfen .pill:has-text("wartet aufs Büro")'); print(taker, 'übernimmt')
    e.reload(); e.wait_for_selector(f'.card.hero .pill:has-text("{taker} übernimmt")'); print('Erich sieht:', taker, 'übernimmt')
    # Ferien
    m=phone('Margrit'); m.wait_for_selector('button:has-text("Ferien eintragen")'); m.click('button:has-text("Ferien eintragen")')
    m.wait_for_selector('.modal input[type=date]')
    first = m.evaluate("[...document.querySelectorAll('.card.hero .big-date')].map(x=>x.textContent)[0]")
    nxt = m.evaluate("(async()=>{const r=await import('./js/api.js');const h=await r.driver.call('d_home');return h.next[0].date})()")
    from datetime import date, timedelta
    end=(date.fromisoformat(nxt)+timedelta(days=9)).isoformat()
    m.fill('.modal input[type=date] >> nth=0', nxt); m.fill('.modal input[type=date] >> nth=1', end); m.fill('.modal input[type=text]', 'Ferien Tessin')
    m.screenshot(path=str(OUT/'3-ferien-modal.png'))
    m.click('.modal button:has-text("Eintragen")'); m.wait_for_selector('text=Ferien eingetragen'); m.screenshot(path=str(OUT/'4-ferien-konflikt.png'))
    m.click('.modal button:has-text("Verstanden")'); m.wait_for_selector('.card:has-text("Eingetragen") li'); m.wait_for_timeout(300)
    m.screenshot(path=str(OUT/'5-home-margrit.png'), full_page=True)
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
    print('Erich Änderungen:', e.locator('#sec-aenderungen li').count())
    c.reload(); c.wait_for_selector('.card.hero'); print(taker, 'nächster Einsatz:', c.locator('.card.hero .big-date').text_content())
    b.close()
print('ERRORS:', errs or 'keine')
