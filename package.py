from pathlib import Path
from base64 import b64encode
import sys
draft='draft' in sys.argv
def data(file,kind):
 return 'data:'+kind+';base64,'+b64encode(Path(file).read_bytes()).decode()
s=Path('template.html').read_text()
s=s.replace('__BAKED__','' if draft else 'data-baked="true"')
s=s.replace('__HOUSE__',Path('spec.json').read_text()).replace('__BUNDLE__',Path('bundle.js').read_text().replace('</script','<\/script'))
s=s.replace('__BASE__',data('draft.glb' if draft else 'baked.glb','model/gltf-binary')).replace('__ROOF__',data('roof.glb','model/gltf-binary'))
s=s.replace('__SKY__',data('sky.jpg','image/jpeg') if Path('sky.jpg').exists() else '')
s=s.replace('__ATLAS__','' if draft else data('illumination.jpg','image/jpeg'))
Path('IRGE - 3D лаборатория.html').write_text(s)
