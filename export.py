import bpy,sys,os,math,json,random
from mathutils import Vector
root=os.environ.get('IRGE_RENDER_ASSETS',os.path.dirname(os.path.abspath(__file__)))
s=json.load(open(os.getenv('IRGE_SPEC',root+'/spec.json'))); p=s['p']; W,D,H=p['width'],p['depth'],p['height']
shot='room-3'; draft=False
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'; scene.cycles.samples=int(os.getenv('IRGE_SAMPLES','14'))
scene.cycles.use_denoising=False;scene.cycles.max_bounces=6;scene.cycles.adaptive_threshold=.066
scene.render.resolution_x=int(os.getenv('IRGE_PANO_WIDTH','1536')); scene.render.resolution_y=scene.render.resolution_x//2
scene.view_settings.view_transform='AgX'; scene.view_settings.look='AgX - Medium High Contrast'; scene.view_settings.exposure=-.43
scene.render.image_settings.file_format='PNG'
scene.render.filepath=root+'/'+shot+'.png'
mat={}
def lin(v):return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
def M(hexcode, rough=.62, texture=''):
 key=(hexcode,rough,texture)
 if key in mat:return mat[key]
 m=bpy.data.materials.new(hexcode+texture);m.use_nodes=True
 n=m.node_tree.nodes;l=m.node_tree.links;b=n.get('Principled BSDF')
 rgba=tuple(lin(int(hexcode.lstrip('#')[i:i+2],16)/255) for i in [0,2,4]);b.inputs['Base Color'].default_value=(*rgba,1);b.inputs['Roughness'].default_value=rough
 if texture:
  coord=n.new('ShaderNodeTexCoord')
  noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=7 if texture=='oak' else 32
  v=n.new('ShaderNodeVectorMath');v.operation='MULTIPLY';v.inputs[1].default_value=(5,.42,13) if texture=='oak' else (1,1,1)
  l.new(coord.outputs['Object'],v.inputs[0]);l.new(v.outputs['Vector'],noise.inputs['Vector'])
  ramp=n.new('ShaderNodeValToRGB')
  for e,f in zip(ramp.color_ramp.elements,[.68,1.16]):e.color=(*(min(1,x*f) for x in rgba),1)
  l.new(noise.outputs['Fac'], ramp.inputs[0]);l.new(ramp.outputs[0],b.inputs['Base Color'])
  bump=n.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.014 if texture=='gravel' else .008;bump.inputs['Strength'].default_value=.18
  l.new(noise.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs['Normal'],b.inputs['Normal'])
 if texture=='glass':b.inputs['Transmission Weight'].default_value=.97;b.inputs['IOR'].default_value=1.45
 mat[key]=m;return m
ivory=M('E2DAD0',.82,'plaster'); white=M('F1E8DB',.8,'plaster')
wood=M('B38A65',.48,'oak'); walnut=M('85604A',.42,'oak')
fabric=M('C9BFB0',.90,'linen'); cushion=M('9B7256',.85,'linen')
dark=M('252927',.55); linen=M('DED7C4',.90,'linen'); moss=M('687354',.87,'linen')
glass=M('D3EBED',.07,'glass'); gravel=M('625B50',.93,'gravel')
grass=M('666B48',.91,'gravel'); wall=M('E3D4BF',.78,'plaster')
def paint(o,n,m,bevel=0):
 o.name=n;o.data.materials.append(m)
 if bevel>0:
  q=o.modifiers.new('Soft edges','BEVEL');q.width=bevel;q.segments=3
  o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 return o
def box(n,x,y,z,w,d,h,m,b=.014):
 if min(w,d,h)<=.0001:return
 mesh=bpy.data.meshes.new(n)
 mesh.from_pydata([(x+u*w,y+v*d,z+l*h) for u,v,l in ((0,0,0),(1,0,0),(1,1,0),(0,1,0),(0,0,1),(1,0,1),(1,1,1),(0,1,1))],[],[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
 mesh.update();o=bpy.data.objects.new(n,mesh);scene.collection.objects.link(o)
 o.location=(x+w/2,y+d/2,z+h/2)
 for v in mesh.vertices:v.co-=o.location
 return paint(o,n,m,min(b,min(w,d,h)*.27))

def cyl(n,x,y,z,r,h,m,rTop=None):
 bpy.ops.mesh.primitive_cone_add(vertices=32,radius1=r,radius2=r if rTop is None else rTop, depth=h,location=(x,y,z+h/2))
 return paint(bpy.context.object,n,m,.008)
def sphere(n,x,y,z,radii,m):
 bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=1,location=(x,y,z));o=bpy.context.object;o.scale=radii;return paint(o,n,m)
def face(o,t):o.rotation_euler=(Vector(t)-o.location).to_track_quat('-Z','Y').to_euler()
def area(n,pos,t,power,size,c=(1,.91,.79)):
 d=bpy.data.lights.new(n,'AREA');d.energy=power;d.shape='DISK';d.size=size;d.color=c
 o=bpy.data.objects.new(n,d);scene.collection.objects.link(o);o.location=pos;face(o,t)
def ray():
 d=bpy.data.lights.new('Late morning sun','SUN');d.energy=2.2;d.angle=.105;d.color=(1,.92,.8)
 o=bpy.data.objects.new('Late morning sun',d);scene.collection.objects.link(o);o.location=(W*.4,-11,13);face(o,(W*.4,2,0))
scene.world=bpy.data.worlds.new('Daylight');scene.world.use_nodes=True
nt=scene.world.node_tree;sky=nt.nodes.new('ShaderNodeTexSky');sky.sky_type='NISHITA';sky.sun_disc=False;sky.sun_elevation=math.radians(36);sky.sun_rotation=math.radians(264);sky.air_density=1.1
nt.links.new(sky.outputs[0],nt.nodes['Background'].inputs[0]);nt.nodes['Background'].inputs[1].default_value=.26
ext=shot=='front'; cut=shot=='cut'
def grounded_wood():
 path=root+'/oak-color.jpg'
 if not os.path.exists(path):return M('AC8869',.53,'oak')
 m=M('AC8869',.53);t=m.node_tree;h=t.nodes.get('Principled BSDF')
 uv=t.nodes.new('ShaderNodeTexCoord');mp=t.nodes.new('ShaderNodeVectorMath');mp.operation='MULTIPLY';mp.inputs[1].default_value=(.58,.58,.58)
 t.links.new(uv.outputs['Object'],mp.inputs[0]);uv.object=origin
 tex=t.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(path,check_existing=True);t.links.new(mp.outputs['Vector'],tex.inputs['Vector'])
 t.links.new(tex.outputs['Color'],h.inputs['Base Color'])
 bump=t.nodes.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.009;bump.inputs['Strength'].default_value=.24
 t.links.new(tex.outputs['Color'],bump.inputs['Height']);t.links.new(bump.outputs['Normal'],h.inputs['Normal'])
 return m
origin=bpy.data.objects.new('Metric texture origin',None);scene.collection.objects.link(origin)
wood_floor=grounded_wood()
env=root+'/garden.exr'
if os.path.getsize(env) > 120000 if os.path.exists(env) else False:
 tex=nt.nodes.new('ShaderNodeTexEnvironment');tex.image=bpy.data.images.load(env,check_existing=True)
 nt.links.new(tex.outputs['Color'],nt.nodes['Background'].inputs[0]);nt.nodes['Background'].inputs[1].default_value=.42
else: env=None
for b in [*s['walls'],*([*s['roof'],*s['entry']] if ext else []),*([] if ext else s['fixtures'])]:
 n=b['name'];m=white
 if n.startswith('floor-'):
  if n in ('floor-bath','floor-utility'):m=M('A69D8D',.63,'plaster')
  elif ext or cut:m=wood
  else:continue
 elif n=='window-glass':
  if not ext:continue
  m=glass
 elif n.startswith('roof'):m=dark
 elif n=='entry-door':m=walnut
 elif n=='entry-glass':m=glass
 elif n.startswith('entry-handle'):m=dark
 elif n in ('front-wall','back-wall','outer-side','window-sill','window-header','entry-lintel'):m=wall if ext else ivory
 elif n in ('inner-wall','inner-lintel','partition'):m=white
 elif n.startswith('foundation'):m=gravel if ext else ivory
 else:
  col=b['color'];m=M(col,.51,'oak' if 'cabinet' in n or 'vanity' in n else '')
 box(n,*[b[k] for k in ('x','y','z','w','d','h')],m)
for x in [b for b in s['walls'] if b['name']=='window-glass']:
 a,y,z,w,d,h=[x[k] for k in ('x','y','z','w','d','h')]
 if d>=w:continue
 for xx in (a,a+w-.035):box('Window jamb',xx,y-.045,z,.035,.11,h,dark)
 for zz in (z,z+h-.032):box('Window frame',a,y-.045,zz,w,.11,.032,dark)
 box('Window mullion',a+w*.56,y-.044,z,.031,.11,h,dark)
 if not ext:box('Travertine sill',a-.055,y-.11,z-.047,w+.11,.27,.046,ivory)
rng=random.Random(118)
rooms=p['rooms']; entrance=next(o for o in p['openings'] if o['kind']=='entrance');qx=(entrance['from']+entrance['to'])/2
if not ext:
 if not cut:
  for i,r in enumerate(rooms):
   if r['t']=='bath':continue
   box('Oak flooring',r['x']+.018,r['y']+.018,-.008,r['w']-.036,r['d']-.036,.025,wood_floor,0)
  box('Ceiling',-.055,-.065,H,W+.11,D+.13,.08,white)
 lr=next(r for r in rooms if r['t']=='living'); lw,ld=lr['w'],lr['d']; old_living={o.name for o in scene.objects}
 box('Woven wool rug',.61,1.08,.018,2.63,2.22,.021,linen,.008)
 box('Modular sofa plinth',.26,1.09,.12,.86,2.59,.25,fabric,.07)
 for i in range(3):
  y=1.20+i*.79
  box('Sofa seat',.38,y,.36,.69,.76,.15,fabric,.07)
  box('Sofa back',.26,y,.48,.26,.76,.41,fabric,.11)
  pillow=box('Linen cushion',.48,y+.17,.55,.16,.46,.43,cushion if i==1 else linen,.13);pillow.rotation_euler[1]=-.19
 for y in (1.09,3.52):box('Sofa arm',.32,y,.35,.77,.16,.29,fabric,.075)
 cyl('Coffee table top',1.97,2.25,.38,.48,.06,walnut)
 for dx,dy in ((-.22,-.21),(.23,-.21),(0,.25)):cyl('Coffee table leg',1.97+dx,2.25+dy,.045,.043,.34,walnut,.054)
 box('Book',1.81,2.11,.443,.25,.18,.026,moss,.004);cyl('Ceramic bowl',2.16,2.23,.449,.083,.05,ivory,.108)
 box('Low oak credenza',3.54,3.3,.105,.61,.69,.44,walnut)
 box('Spread of art',.07,1.6,1.42,.042,1.08,.74,dark)
 box('Unframed art field',.115,1.63,1.45,.009,1.02,.68,cushion,.001)
 box('Burnt umber accent',.126,1.85,1.58,.008,.31,.31,moss,.002)
 cyl('Pendant downrod',2.44,2.3,H-.49,.01,.49,dark)
 cyl('Linen pendant',2.44,2.3,H-.72,.28,.27,linen,.16)
 # Reuse the authored sofa set in the actual living-room bounds.
 sx,sy=lw/4.411549154227194,ld/4.393953939957689
 for item in list(scene.objects):
  if item.name in old_living:continue
  item.location.x=lr['x']+item.location.x*sx;item.location.y=lr['y']+item.location.y*sy
  item.scale.x*=sx;item.scale.y*=sy
 for r in rooms:
  if r['t']!='bed':continue
  xx=r['x']+.31;yy=r['y']+1.91;ww=min(r['w']-.8,1.57)
  box('Oak bed frame',xx,yy,.105,ww,2.05,.23,walnut,.045)
  box('Padded headboard',xx-.025,yy+1.91,.22,ww+.05,.10,.83,fabric,.042)
  box('Mattress',xx+.037,yy+.02,.337,ww-.074,1.89,.24,linen,.065)
  box('Textured duvet',xx+.045,yy+.063,.52,ww-.09,1.32,.09,moss,.043)
  for i in range(2):box('Pillow',xx+.11+i*(ww*.5-.075),yy+1.43,.57,ww*.5-.13,.38,.12,ivory,.048)
  box('Bedside oak block',xx+ww+.14,yy+1.58,.05,.38,.40,.43,wood,.014)
  cyl('Night lamp',xx+ww+.33,yy+1.78,.49,.065,.30,dark)
  cyl('Night lamp shade',xx+ww+.33,yy+1.78,.69,.118,.19,linen,.083)
 for o in p['openings']:
  if o['kind']!='interior':continue
  a,f,z,h=o['from'],o['fixed'],0,o['height'];b=o['to']
  if o['axis']=='x':
   for x in [a-.019,b-.014]:box('Door lining',x,f-.07,0,.035,.14,h,walnut)
   box('Door frame top',a-.019,f-.07,h-.032,b-a+.037,.14,.037,walnut)
  else:
   for y in [a-.019,b-.014]:box('Door lining',f-.07,y,0,.14,.035,h,walnut)
   box('Door frame top',f-.07,a-.019,h-.032,.14,b-a+.037,.037,walnut)
if ext:
 box('Terrain',-45,-40,-.39,100,100,.125,grass)
 box('Gravel apron',-.7,-1.10,-.255,W+1.38,D+1.88,.036,gravel)
 box('Entry step',qx-1.03,-.74,-.22,2.06,.72,.21,M('A69C8C',.77,'plaster'))
 for j in range(5):box('Brushed stone path',qx-.68,-1.22-j*.67,-.245,1.36,.60,.045,M(rng.choice(['B1A28D','A89C8A','A69C8C']),.82,'plaster'))
 needles=[M(x,.87,'gravel') for x in ['555D39','626644','7C7951','4F6046']]
 for i in range(135):
  x=rng.uniform(-3.7,W+3.5); y=rng.uniform(-8,D+5)
  if (-.6<x<W+.6 and -1.1<y<D+.65) or (abs(x-qx)<1.08 and y<0):continue
  rr=rng.uniform(.06,.33);sphere('Drought-tolerant bunchgrass',x,y,-.13,(rr,rr*.65,rr*rng.uniform(.6,1.7)),rng.choice(needles))
 for x,y,hh in [(-2.6,3,3.3),(W+2.1,6,4.1),(W+3.9,10.2,4.0),(-4.4,8.8,4.6),(W*.67,D+4,4.4)]:
  cyl('Birch / small trunk',x,y,-.21,.075,hh*.87,gravel,.036)
  for i in range(13):
   ang=rng.uniform(0,6.3); rr=rng.uniform(.20,1.06);z=rng.uniform(.48,.94)*hh
   sphere('Foliage cluster',x+math.sin(ang)*rr,y+math.cos(ang)*rr,z,(.4+.27*rr,.4+.31*rr,.4+.34*rr),rng.choice(needles))
else:
 box('Exterior horizon',-3 if env else -35,-3 if env else -35,-.385,W+6 if env else 90,D+6 if env else 90,.1,grass if not cut else M('A39C8D',.79))
ray()

# Consistent soft ambient and practicals for all camera points in the same scene.
for rr in rooms:
 x,y=rr['x']+rr['w']*.5,rr['y']+rr['d']*.5
 if rr['t']=='hall':
  for shift in ([-.36,.36] if rr['w']<3 else [-2.35,0,2.35]):
   xx=x+(shift if rr['w']>3 else 0); yy=y+(shift*2.6 if rr['w']<3 else 0)
   cyl('Recessed downlight',xx,yy,H-.031,.076,.032,M('F8EFE0',.37))
   area('Recessed warm light',(xx,yy,H-.08),(xx,yy,0),34,.22,(1,.81,.66))
 elif rr['t']=='bed':
  area('Ceiling bounce',(x,y,H-.19),(x,y,.1),48,1.5)
 elif rr['t'] in ('bath','kitchen'):
  area('Ceiling light',(x,y,H-.13),(x,y,.05),103,1.03)
for rr in [r for r in rooms if r['t'] in ('living','bed','kitchen')]:
 wx=rr['x']+rr['w']*.5; south=rr['y']<2; win=-.14 if south else D+.18
 area('Natural window bounce',(wx,win,1.73),(wx,rr['y']+rr['d']*.48,.86),135 if south else 270,1.45,(.82,.91,1))
area('Lounge practical',(2.44,2.3,H-.73),(2.36,2.1,.3),41,.43)
# Entry door open inward against the wall and openings dressed with frames.
hinge=entrance['from']+.038
door=box('Entry oak leaf open',hinge,.11,.025,.045,.86,2.05,walnut)
box('Entry handle',hinge+.041,.86,1.02,.105,.037,.027,dark)
entry=rooms[entrance['rooms'][0]]
b=entry['x']
box('Entry bench',b+.075,.49,.34,.29,1.34,.12,wood)
for yy in (.56,1.68):box('Entry bench brackets',b+.10,yy,.023,.23,.053,.34,dark)
for j in range(17):box('Oak entry slat',b+.071,.47+.084*j,.66,.044,.033,1.68,wood)
box('Washable runner',b+.42,.49,.021,.75,1.45,.014,moss,.002)
# Hall pictures, kitchen wall shelving and small accessories.
hall=next(r for r in rooms if r['n']=='Распределительный холл')
for xx in (1.89,2.53,3.12,8.0):
 yy=hall['y']+.068
 box('Hall framed artwork',xx,yy,1.36,.43,.024,.49,dark)
 box('Hall art paper',xx+.024,yy+.022,1.386,.385,.008,.434,linen,.002)
 box('Hall print',xx+.10,yy+.031,1.46,.17,.008,.26,cushion,.001)
# Exterior foliage as visible through the original windows, not new openings.
leaf=[M(x,.83,'linen') for x in ('6F7646','8F8D52','525E38','6D7956')]
# Natural photographed surroundings (CC0 Poly Haven) replace the abstract exterior, if available.
if not env:
 for X,Y,siz in [(.7,-4.0,.83),(-2.4,-5.2,.98),(8.5,-5.6,1.08),(10.4,-3.9,.72),(1.8,D+4.8,1),(5.2,D+6.1,.8),(9,D+4.7,1.1)]:
  cyl('Garden tree trunk',X,Y,-.3,.038,2.31*siz,walnut,.015)
  for j in range(8):
   a=rng.random()*6.29; u=rng.uniform(.1,1.1)
   sphere('Garden foliage',X+math.cos(a)*u*siz,Y+math.sin(a)*u*siz,rng.uniform(1.64,3.7)*siz,(.56*siz,.48*siz,.64*siz),rng.choice(leaf))
# Trim along continuous walls only, never across a doorway.
for rr in rooms:
 if abs(rr['x'])<1e-6:box('Fitted skirting',rr['x']+.057,rr['y']+.035,.024,.021,rr['d']-.070,.079,white,.004)
 if abs(rr['x']+rr['w']-W)<1e-6:box('Fitted skirting',W-.079,rr['y']+.035,.024,.021,rr['d']-.07,.079,white,.004)
 if abs(rr['y']+rr['d']-D)<1e-6:box('Fitted skirting',rr['x']+.035,D-.079,.024,rr['w']-.07,.021,.079,white,.004)
# Lightweight curtains, physically modelled folds, flanking original windows.
def curtain(n,x,y,width):
 verts=[];faces=[];N=29;L=14
 for j in range(L):
  t=j/(L-1)
  for i in range(N):
   u=i/(N-1);verts.append((x+width*u+.038*t*math.sin(u*math.pi),y+.043*math.sin(u*math.pi*9.3+t*.68),H-.13-t*(H-.24)-.010*math.cos(u*math.pi*7)*t))
 for j in range(L-1):
  for i in range(N-1):
   k=j*N+i;faces.append((k,k+1,k+1+N,k+N))
 me=bpy.data.meshes.new(n);me.from_pydata(verts,[],faces);me.update()
 ob=bpy.data.objects.new(n,me);scene.collection.objects.link(ob)
 ob.data.materials.append(M('E0D7C4',.93,'linen'))
 for face0 in ob.data.polygons:face0.use_smooth=True
 so=ob.modifiers.new('Woven material edge','SOLIDIFY');so.thickness=.003
for x in [bb for bb in s['walls'] if bb['name']=='window-glass']:
 if x['d']>=x['w']:continue
 y=x['y']+(.137 if x['y']<D/2 else -.137)
 for xx in (x['x']-.18,x['x']+x['w']+.012):curtain('Linen drape',xx,y,.24)
# Real furniture proportions retained; small close-range accents help show movement.
plantx,planty=.42,.57
cyl('Stoneware plant pot',plantx,planty,.022,.145,.28,M('857768',.74,'plaster'),.18)
for i in range(15):
 a=rng.uniform(0,6.283); r=rng.uniform(.09,.34); z=rng.uniform(.36,.81)
 o=sphere('Olive leaf',plantx+r*math.sin(a),planty+r*math.cos(a),z,(.046,.15,.026),rng.choice(leaf));o.rotation_euler=(.35,a*.3,a)

# One exact world. The roof and ceilings are exported separately for the cutaway.
for z in s['roof']:
 box(z['name'],*[z[k] for k in ('x','y','z','w','d','h')],M('474747',.91,'plaster'))
# Extra detailed furniture fittings for real close-range navigation.
kit=next(r for r in rooms if r['t']=='kitchen')
kx=kit['x']+kit['w']*.52; ky=kit['y']+kit['d']*.59
box('Kitchen dining top',kx-.54,ky-.37,.742,1.08,.74,.046,walnut,.022)
for dx in (-.43,.43):
 for dy in (-.25,.25):cyl('Table leg',kx+dx,ky+dy,.025,.027,.722,dark,.022)
for yy in (-.64,.61):
 box('Chair upholstered seat',kx-.22,ky+yy-.20,.439,.44,.41,.064,fabric,.04)
 box('Chair back oak',kx-.22,ky+yy+(-.20 if yy<0 else .14),.47,.44,.06,.38,wood,.023)
 for xx in (-.16,.16):
  for ddy in (-.13,.13):cyl('Dining chair leg',kx+xx,ky+yy+ddy,.02,.018,.42,dark,.015)
cyl('Fruit bowl',kx-.14,ky,.789,.13,.045,ivory,.19)
for j in range(5):sphere('Fruit',kx-.14+math.sin(j*1.3)*.072,ky+math.cos(j*1.3)*.074,.855,(.044,.043,.044),M('9B683C',.51))
# Light fixture and micro contours; doors and walls remain based on the original plan.
bath=next(r for r in rooms if r['t']=='bath' and r['n']=='Семейный санузел')
bx=bath['x']+.16;by=bath['y']+bath['d']-1.14
box('Bath mirror',bx,by,1.11,.024,.53,.70,M('C2CBC8',.16),.006)
box('Bath mirror trim',bx-.014,by-.022,1.10,.014,.574,.018,dark)
for y in (by-.023,by+.557):box('Bath mirror trim',bx-.014,y,1.10,.014,.017,.735,dark)
# Keep the exact source model reconstructable, including the collision hull.
bpy.context.view_layer.update()
out=os.environ.get('IRGE_OUT','/tmp/irge-live3d')
objects=[o for o in scene.objects if o.type=='MESH']
roof=[o for o in objects if 'roof' in o.name.lower() or o.name.startswith('Ceiling')]
ground=[o for o in objects if o.name.startswith('Exterior horizon')]
bake=[o for o in objects if o not in roof and o not in ground]
def selection(group):
 bpy.ops.object.select_all(action='DESELECT')
 for o in group:o.select_set(True)
 bpy.context.view_layer.objects.active=group[0]
def export(group, name, materials='EXPORT'):
 selection(group)
 bpy.ops.export_scene.gltf(filepath=out+'/'+name,export_format='GLB',use_selection=True,export_yup=True,export_materials=materials)
export(roof,'roof.glb')
if os.getenv('IRGE_DRAFT')=='1':export(bake,'draft.glb')
print('DRAFT READY',len(bake),flush=True)
selection(bake)
# Apply bevels/normals before unwrapping, preserving the real rendered contour.
bpy.ops.object.convert(target='MESH')
bake=list(bpy.context.selected_objects)
bpy.context.view_layer.objects.active=bake[0]
bpy.ops.object.join();combined=bpy.context.object;combined.name='IRGE 118 — exact scene'
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(72),island_margin=.0033,area_weight=.15,correct_aspect=True,scale_to_bounds=True)
bpy.ops.object.mode_set(mode='OBJECT')
export([combined],'baked.glb','NONE')
R=int(os.getenv('IRGE_ATLAS','1536'))
img=bpy.data.images.new('Full scene diffuse illumination',width=R,height=R,alpha=False,float_buffer=False)
for material in combined.data.materials:
 if material and material.node_tree:
  tree=material.node_tree; node=tree.nodes.new('ShaderNodeTexImage');node.image=img;tree.nodes.active=node;node.select=True
scene.cycles.samples=int(os.getenv('IRGE_BAKE_SAMPLES','11'));scene.cycles.use_adaptive_sampling=True
scene.render.bake.margin=6;scene.render.bake.use_clear=True
scene.render.bake.use_pass_direct=True;scene.render.bake.use_pass_indirect=True;scene.render.bake.use_pass_color=True
selection([combined]);print('BAKING',R,len(combined.data.polygons),flush=True)
bpy.ops.object.bake(type='DIFFUSE')
img.filepath_raw=out+'/illumination.png';img.file_format='PNG';img.save()
scene.cycles.samples=1
scene.render.bake.use_pass_direct=False;scene.render.bake.use_pass_indirect=False;scene.render.bake.use_pass_color=True
bpy.ops.object.bake(type='DIFFUSE')
img.filepath_raw=out+'/albedo.png';img.save()
print('BAKE READY',flush=True)
