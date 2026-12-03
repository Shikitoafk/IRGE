from pathlib import Path
from PIL import Image
import numpy as np,subprocess,sys
root=Path(__file__).parent
a=Path(sys.argv[1]); b=Path(sys.argv[2]); out=Path(sys.argv[3])
def to_pfm(src,dst,linear=False):
 z=np.asarray(Image.open(src).convert('RGB'),dtype=np.float32)/255
 h,w,_=z.shape
 if linear:z=np.where(z<.04045,z/12.92,((z+.055)/1.055)**2.4)
 with dst.open('wb') as f:f.write(f'PF\n{w} {h}\n-1.0\n'.encode());f.write(z[::-1].astype('<f4').tobytes())
 return w,h
raw=a.with_suffix('.color.pfm');al=b.with_suffix('.aux.pfm');result=out.with_suffix('.result.pfm')
w,h=to_pfm(a,raw)
assert to_pfm(b,al,True)==(w,h)
exe=root/'oidn-2.3.3.x86_64.linux/bin/oidnDenoise'
subprocess.run([str(exe),'-d','cpu','--ldr',str(raw),'--srgb','--alb',str(al),'--clean_aux','-o',str(result),'--threads','4','--quality','high'],check=True)
with open(result,'rb') as f:
 assert f.readline().strip()==b'PF';assert tuple(map(int,f.readline().split()))==(w,h)
 byte='<f4' if float(f.readline())<0 else '>f4'
 im=np.frombuffer(f.read(),dtype=byte).reshape(h,w,3)[::-1]
 Image.fromarray(np.round(np.clip(im,0,1)*255).astype(np.uint8)).save(out,quality=94,subsampling=0)
for path in (raw,al,result):path.unlink()
