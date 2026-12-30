"""Teams-Text: nur unterbesetzte Tage, kopieren"""
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787/'; OUT=Path('/home/claude/tools/shots8'); OUT.mkdir(exist_ok=True); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':1440,'height':900}); c.grant_permissions(['clipboard-read','clipboard-write'], origin=BASE.rstrip('/'))
    a=c.new_page(); a.on('pageerror', lambda e: errs.append(str(e)))
    a.goto(BASE+'#/admin'); a.fill('input[type=email]','mzdplus@spitex-abs.ch'); a.fill('input[type=password]','test-pass-123'); a.click('button[type=submit]')
    a.wait_for_selector('text=Perioden'); hrefs=['#/admin/periode/'+i for i in ['6d032561-ce87-4cf2-99a8-e24e289e2e5d', '0b689256-81b7-45aa-9cdd-bff135966846', '97b0d524-2747-4971-8581-4edb06f4c80a', '6e35a8db-35c5-43bc-8cc2-9903a05510a3', '2ace5b7c-147e-4a80-af9c-a645b72f2e4e', '0c1dc849-9216-4570-be52-3c8940ab34ef']][::-1]; print(hrefs)
    for href in hrefs:
        a.goto(BASE+href); a.wait_for_selector('table.plan')
        if a.locator('.view-toggle button:text-is("Einsatzplan")').count(): a.click('.view-toggle button:text-is("Einsatzplan")')
        a.click('button:has-text("Teams-Text")'); a.wait_for_selector('.teams-preview')
        a.wait_for_timeout(300)
        print(href, '|', a.inner_text('.modal p.small.muted'))
        if a.locator('.modal .chip:text-is("Dezember")').count():
            a.click('.modal .chip:text-is("Dezember")'); a.uncheck('.modal label.check input'); a.wait_for_timeout(200)
            print('Dezember inkl. Vergangenheit |', a.inner_text('.modal p.small.muted'))
        if 'Tag' in a.inner_text('.modal p.small.muted') and 'Keine' not in a.inner_text('.modal p.small.muted'):
            a.screenshot(path=str(OUT/'modal.png'))
            a.click('.modal button:has-text("Text kopieren")'); a.wait_for_timeout(400)
            txt=a.evaluate('navigator.clipboard.readText()'); print('--- Zwischenablage ---\n'+txt[:900])
            html=a.evaluate("(async()=>{const it=(await navigator.clipboard.read())[0];return it.types.includes('text/html')?(await (await it.getType('text/html')).text()).slice(0,200):'kein html'})()"); print('HTML:', html)
            break
        a.click('.modal button:has-text("Schliessen")')
    b.close()
print('ERRORS', errs or 'keine')
