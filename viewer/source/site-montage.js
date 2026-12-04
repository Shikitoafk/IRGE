import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import Contract from './contract.cjs';

const {inspectGLB,readSelection}=Contract;
const radians=T.MathUtils.degToRad;
const limit=T.MathUtils.clamp;
const bounds=new T.Plane(new T.Vector3(0,1,0),0);
const MAPS=['map','normalMap','roughnessMap','metalnessMap','emissiveMap','alphaMap','aoMap','lightMap'];

function meta(object,key) {
  for(let node=object;node;node=node.parent) if(node.userData[key]!==undefined) return node.userData[key];
}

function free(roots,extra=[]) {
  const geometries=new Set(),materials=new Set(),textures=new Set(extra);
  for(const root of roots)root.traverse(object=>{
    if(object.geometry)geometries.add(object.geometry);
    for(const material of [object.material??[]].flat()){
      materials.add(material);
      for(const key of MAPS)if(material[key])textures.add(material[key]);
    }
  });
  const bitmaps=new Set();
  for(const texture of textures){bitmaps.add(texture.source?.data);texture.dispose();}
  for(const bitmap of bitmaps)bitmap?.close?.();
  for(const material of materials)material.dispose();
  for(const geometry of geometries)geometry.dispose();
}

function glass(spec,building) {
  const finish=new T.MeshPhysicalMaterial({color:'#dce9ee',roughness:.11,metalness:.14,
    transparent:true,opacity:.40,depthWrite:false,envMapIntensity:1.1});
  for(const b of spec.walls.filter(box=>box.name==='window-glass')){
    const dimensions=b.d>b.w?[.014,b.h,b.d]:[b.w,b.h,.014];
    const panel=new T.Mesh(new T.BoxGeometry(...dimensions),finish);
    panel.position.set(b.x+b.w/2,b.z+b.h/2,-b.y-b.d/2);
    building.add(panel);
  }
}

function shadowTexture() {
  const canvas=Object.assign(document.createElement('canvas'),{width:128,height:128});
  const ctx=canvas.getContext('2d');
  ctx.filter='blur(9px)';
  ctx.fillStyle='#fff';
  ctx.fillRect(22,22,84,84);
  return new T.CanvasTexture(canvas);
}

function setupScene(bundle,main,roof,atlas,onLost) {
  const scene=new T.Scene();
  const canvas=document.createElement('canvas');
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,premultipliedAlpha:true,
    powerPreference:'high-performance',preserveDrawingBuffer:true});
  const camera=new T.PerspectiveCamera(43,1,.05,500);
  const building=new T.Group(),house=new T.Group();
  const {width,depth}=bundle.house.p;
  const span=Math.hypot(width,depth);
  const ambient=new T.HemisphereLight('#e9f2ff','#c1b3a0',1.7);
  const light=new T.DirectionalLight('#fff2da',2.4);
  light.castShadow=true;
  light.shadow.mapSize.set(2048,2048);
  light.shadow.normalBias=.018;
  light.shadow.bias=-.0002;
  const shadow=new T.Mesh(new T.PlaneGeometry(450,450),new T.ShadowMaterial({color:'#172336',opacity:.36}));
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=-.005;
  shadow.receiveShadow=true;
  const contact=new T.Mesh(new T.PlaneGeometry(width*1.6,depth*1.6),
    new T.MeshBasicMaterial({map:shadowTexture(),color:'#171b1c',opacity:.33,transparent:true,depthWrite:false,toneMapped:false}));
  contact.rotation.x=-Math.PI/2;
  contact.position.y=.004;
  contact.renderOrder=1;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.VSMShadowMap;
  renderer.localClippingEnabled=true;
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.AgXToneMapping;
  renderer.setClearColor(0,0);
  atlas.flipY=false;
  atlas.channel=1;
  atlas.generateMipmaps=false;
  atlas.minFilter=T.LinearFilter;

  let sky=null;
  main.traverse(object=>{
    if(meta(object,'irgeRole')==='sky'&&object.isMesh)sky=object.material.map;
    if(meta(object,'irgeRole')==='site'||meta(object,'irgeRole')==='sky'||meta(object,'irgeCollider')||
       /^IRGE[_ ]decor$/i.test(object.name))object.visible=false;
  });
  if(sky){
    sky.mapping=T.EquirectangularReflectionMapping;
    scene.environment=sky;
    scene.environmentIntensity=.20;
  }
  if(!inspectGLB(bundle.model).nodes.some(node=>node.extras?.irgeRole==='glass'))glass(bundle.house,main);
  const materialSet=new Set();
  for(const root of [main,roof])root.traverseVisible(object=>{
    if(!object.isMesh)return;
    object.castShadow=!object.material.transparent;
    object.receiveShadow=true;
    const scale=meta(object,'irgeLightmapScale');
    for(const material of [object.material].flat()){
      if(materialSet.has(material))continue;
      materialSet.add(material);
      material.clippingPlanes=[bounds];
      material.clipShadows=true;
      if(object.geometry.attributes.uv1&&Number.isFinite(scale)){
        material.lightMap=atlas;
        material.lightMapIntensity=scale*.37;
        material.aoMap=null;
      }
      material.needsUpdate=true;
    }
  });
  // Keep the metric buffers intact. Move only the house's origin to its placement pivot.
  house.position.set(-width/2,.13,depth/2);
  house.add(main,roof);
  building.add(house);
  scene.add(building,ambient,light,light.target,shadow,contact);
  const ray=new T.Raycaster(),anchor=new T.Vector3(),look=new T.Vector3();

  function draw(widthPx,heightPx,p) {
    if(canvas.width!==widthPx||canvas.height!==heightPx)renderer.setSize(widthPx,heightPx,false);
    camera.aspect=widthPx/heightPx;
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(radians(p.lens/2))/camera.aspect));
    const vertical=Math.tan(radians(camera.fov/2));
    camera.rotation.set(-Math.atan((.5-p.horizon/100)*2*vertical),0,radians(p.roll),'YXZ');
    camera.position.set(0,1,0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const nx=p.x*.02-1,ny=1-limit(p.y,p.horizon+7,97)*.02;
    ray.setFromCamera({x:nx,y:ny},camera);
    camera.getWorldDirection(look);
    if(ray.ray.direction.y>=-.025)return false;
    const widthFraction=p.scale*.0055;
    const distance=span/(2*vertical*camera.aspect*widthFraction);
    const atHeightOne=ray.ray.direction.dot(look)/(-ray.ray.direction.y);
    camera.position.y=distance/atHeightOne;
    camera.updateMatrixWorld();
    ray.setFromCamera({x:nx,y:ny},camera);
    if(!ray.ray.intersectPlane(bounds,anchor))return false;
    building.position.copy(anchor);
    building.rotation.y=radians(p.angle);
    contact.position.x=anchor.x;
    contact.position.z=anchor.z;
    contact.rotation.z=building.rotation.y;

    const azimuth=radians(p.sun),altitude=radians(p.elevation);
    const horizontal=span*3;
    light.target.position.copy(anchor);
    light.position.set(anchor.x+horizontal*Math.cos(azimuth),horizontal*Math.tan(altitude),anchor.z+horizontal*Math.sin(azimuth));
    const reach=span*(1.1+.8/Math.tan(altitude));
    const volume=light.shadow.camera;
    volume.left=volume.bottom=-reach;
    volume.right=volume.top=reach;
    volume.far=light.position.distanceTo(anchor)+reach*3;
    volume.updateProjectionMatrix();
    light.shadow.radius=p.softness/6;
    light.shadow.blurSamples=8;
    const warmth=p.warmth*.006;
    light.color.setRGB(1+warmth*.55,1,1-warmth*.42);
    ambient.color.setRGB(.83+warmth*.20,.91,.99-warmth*.11);
    light.intensity=2.6*(1-p.softness*.006);
    ambient.intensity=1.15+p.softness*.009;
    shadow.material.opacity=p.shadow*.006;
    contact.material.opacity=p.shadow*.0045;
    renderer.toneMappingExposure=2**p.exposure;
    renderer.render(scene,camera);
    return !renderer.getContext().isContextLost();
  }
  canvas.addEventListener('webglcontextlost',onLost,{once:true});
  return {canvas,draw,hash:bundle.house.hash,dispose(){
    canvas.removeEventListener('webglcontextlost',onLost);
    free([scene],[atlas]);
    light.shadow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }};
}

export async function mountMontage({selection,hash,signal,onTransfer,onLost}) {
  const bundle=await readSelection(selection,hash,signal,undefined,onTransfer);
  const meta=inspectGLB(bundle.model);
  if(!meta.nodes?.some(n=>n.extras?.irgeSurface==='lightmap'))throw Error('Detailed PBR scene required');
  const loader=new GLTFLoader();
  const parts=await Promise.allSettled([loader.parseAsync(bundle.model,''),loader.parseAsync(bundle.roof,''),
    createImageBitmap(new Blob([bundle.illumination],{type:'image/png'}),{colorSpaceConversion:'none'})]);
  const [main,roof,image]=parts.map(part=>part.value);
  let atlas;
  try{
    const failure=parts.find(part=>part.status==='rejected');
    if(failure)throw failure.reason;
    signal.throwIfAborted();
    atlas=new T.Texture(image);
    atlas.colorSpace=T.SRGBColorSpace;
    atlas.needsUpdate=true;
    return setupScene(bundle,main.scene,roof.scene,atlas,onLost);
  }catch(error){
    free([main?.scene,roof?.scene].filter(Boolean),atlas?[atlas]:[]);
    if(!atlas)image?.close();
    throw error;
  }
}
