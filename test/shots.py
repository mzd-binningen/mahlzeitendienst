import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787/'; OUT=Path('/home/claude/tools/shots2'); OUT.mkdir(exist_ok=True)
PINS=json.loads(Path('/home/claude/mzd/private/pins.json').read_text())
sizes={'phone':(390,844,True),'ipad':(820,1180,True),'desk':(1440,900,False)}
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,(w,hh,mob) in sizes.items():
        ctx=b.new_context(viewport={'width':w,'height':hh}, device_scale_factor=1, is_mobile=mob, has_touch=mob)
        pg=ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE); pg.wait_for_selector('.name-tile'); pg.screenshot(path=str(OUT/f'{name}-1-names.png'))
        pg.click('.name-tile:has-text("Erich")')
        for c in PINS['Erich']: pg.click(f'.pin-pad button:text-is("{c}")')
        pg.wait_for_selector('.card.hero'); pg.wait_for_timeout(300); pg.screenshot(path=str(OUT/f'{name}-2-home.png'))
        pg.goto(BASE+'#/plan'); pg.wait_for_selector('.month-nav'); 
        if pg.locator('table.plan').count()==0: pg.click('.view-toggle button:text-is("Tabelle")')
        pg.wait_for_selector('table.plan'); pg.click('.month-nav .btn >> nth=1'); pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT/f'{name}-3-plantable.png'))
        ctx2=b.new_context(viewport={'width':w,'height':hh}, is_mobile=mob, has_touch=mob); a=ctx2.new_page()
        a.on('pageerror', lambda e: errs.append(str(e)))
        a.goto(BASE+'#/admin'); a.wait_for_selector('input[type=email]'); a.screenshot(path=str(OUT/f'{name}-4-login.png'))
        a.fill('input[type=email]','mzdplus@spitex-abs.ch'); a.fill('input[type=password]','test-pass-123'); a.click('button[type=submit]')
        a.wait_for_selector('text=Perioden'); a.wait_for_timeout(300); a.screenshot(path=str(OUT/f'{name}-5-dash.png'))
        a.click('table.tbl tbody tr >> nth=0'); a.wait_for_selector('table.plan'); a.wait_for_timeout(400)
        a.screenshot(path=str(OUT/f'{name}-6-grid.png'))
        print(name, 'errors:', errs)
        ctx.close(); ctx2.close()
    b.close()
