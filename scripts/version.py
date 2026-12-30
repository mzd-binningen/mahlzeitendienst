"""Setzt eine neue Versionsnummer in index.html, damit Browser nach einem Update
sofort die neuen JS- und CSS-Dateien laden (statt bis zu 10 Min. aus dem Cache).
Vor jedem Commit ausführen: python3 scripts/version.py"""
import json, re, time
from pathlib import Path
root = Path(__file__).resolve().parent.parent
v = time.strftime('%Y%m%d%H%M')
mods = sorted(p.name for p in (root / 'js').glob('*.js') if p.name != 'config.js')
imap = {'imports': {f'./js/{m}': f'./js/{m}?v={v}' for m in mods}}
html = (root / 'index.html').read_text()
block = f'<script type="importmap" id="versions">{json.dumps(imap, separators=(",", ":"))}</script>'
if 'id="versions"' in html:
    html = re.sub(r'<script type="importmap" id="versions">.*?</script>', block, html, flags=re.S)
else:
    html = html.replace('  <link rel="stylesheet" href="css/app.css', '  ' + block + '\n  <link rel="stylesheet" href="css/app.css', 1)
html = re.sub(r'href="css/app\.css(\?v=\d+)?"', f'href="css/app.css?v={v}"', html)
html = re.sub(r'src="js/config\.js(\?v=\d+)?"', f'src="js/config.js?v={v}"', html)
html = re.sub(r'src="js/app\.js(\?v=\d+)?"', f'src="js/app.js?v={v}"', html)
(root / 'index.html').write_text(html)
print('Version', v)
