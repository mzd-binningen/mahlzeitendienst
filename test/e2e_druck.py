"""Druckansicht: PDF-Download im Querformat und CSS-Seitenformat A4 quer"""
import json, io
from pathlib import Path
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
BASE='http://localhost:8787/'; PINS=json.loads(Path('/home/claude/mzd/private/pins.json').read_text()); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':1280,'height':860}, accept_downloads=True); d=c.new_page()
    d.on('pageerror', lambda e: errs.append(str(e)))
    d.goto(BASE); d.wait_for_selector('.name-tile'); d.click('.name-tile:has-text("Erich")')
    for ch in PINS['Erich']: d.click(f'.pin-pad button:text-is("{ch}")')
    d.wait_for_selector('h1.d-hello')
    d.goto(BASE+'#/plan'); d.wait_for_selector('a:has-text("Drucken")')
    href=d.get_attribute('a:has-text("Drucken")','href'); d.goto(BASE+href); d.wait_for_selector('.sheet')
    with d.expect_download(timeout=60000) as dl: d.click('button:has-text("PDF herunterladen")')
    path=dl.value.path(); print('Datei:', dl.value.suggested_filename)
    r=PdfReader(path); print('Seiten:', len(r.pages), [(round(float(pg.mediabox.width)), round(float(pg.mediabox.height))) for pg in r.pages], 'Grösse KB', Path(path).stat().st_size//1024)
    import shutil; shutil.copy(path, '/tmp/test-plan.pdf')
    pdf=d.pdf(prefer_css_page_size=True); r2=PdfReader(io.BytesIO(pdf)); pg=r2.pages[0]
    print('Drucken (CSS):', len(r2.pages), 'Seiten', round(float(pg.mediabox.width)), 'x', round(float(pg.mediabox.height)))
    b.close()
print('ERRORS', errs or 'keine')
