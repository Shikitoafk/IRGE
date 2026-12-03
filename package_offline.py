from pathlib import Path
from base64 import b64encode
import re
def embed(file, kind):
    return 'data:' + kind + ';base64,' + b64encode(Path(file).read_bytes()).decode()
css=Path('onboarding.css').read_text().replace('shanyraq-display.woff',embed('shanyraq-display.woff','font/woff'))
h=Path('index.html').read_text().replace('<link rel="stylesheet" href="onboarding.css">','<style>'+css+'</style>')
h=re.sub(r'<script src="([^"]+\.js)"></script>',lambda m:'<script>\n'+Path(m[1]).read_text()+'\n</script>',h)
for file,kind in [('irge-flow-tour.webp','image/webp'),('irge-flow-tour.mp4','video/mp4'),('irge-render-120-example.webp','image/webp')]:
    h=h.replace(file,embed(file,kind))
h+='\n<!-- Bundled typeface license\n'+Path('typography-license.txt').read_text().replace('-->','-- >')+'\n-->\n'
for f in ['IRGE - Выбор дома.html']:
    Path(f).write_text(h)
