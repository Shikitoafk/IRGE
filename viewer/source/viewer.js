import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import Navigation from './navigation.cjs';
import Contract from './contract.cjs';

const $=id=>document.getElementById(id);
const canvas=$('screen');
const loading=$('loading');
const retryScene=$('retry-scene');
const parentOrigin=window.parent!==window&&/^https?:$/.test(location.protocol)?location.origin:null;
const expected=new URLSearchParams(location.search).get('hash');
const expectedAssetVersion=new URLSearchParams(location.search).get('assetVersion')??undefined;
const referenceAssets=new URLSearchParams(location.search).get('assets')==='reference';
const mobile=matchMedia('(pointer: coarse)').matches;
const materialTextureLimit=768;
const roomProbeLimit=mobile?3:Infinity;
const embedded=Boolean($('house-data').textContent.trim());
const waitMessage='Открываю 3D-сцену…';
const failedMessage='3D-сцена недоступна. Откройте технический вид или попробуйте ещё раз.';
const clockStart=performance.now();
let sourceHash=null;
let conceptIdentity=null;
let detailedVersion;
let controls=null;
let requestedMode=null;

function failScene() {
  loading.hidden=false;
  loading.textContent=parentOrigin?failedMessage:'3D-сцена недоступна. Попробуйте открыть её ещё раз.';
  retryScene.hidden=Boolean(parentOrigin);
  report('failed');
}
retryScene.onclick=()=>location.reload();

function report(state) {
  if(parentOrigin) window.parent.postMessage({type:'irge-view-status',state,hash:sourceHash,
    ...(conceptIdentity?{revisionId:conceptIdentity.revisionId,assetVersion:conceptIdentity.assetVersion}:
      detailedVersion?{assetVersion:detailedVersion}:{})},parentOrigin);
}

function progress(phase,loaded,total) {
  if(parentOrigin) window.parent.postMessage({type:'irge-view-progress',hash:sourceHash,phase,loaded,total},parentOrigin);
}

function reportNavigation(mode) {
  if(parentOrigin) window.parent.postMessage({type:'irge-view-navigation',mode,hash:sourceHash},parentOrigin);
}

function fromParent(data) {
  if(data?.type==='irge-view-mode'&&['walk','plan','exterior','dollhouse','fly'].includes(data.mode)) {
    requestedMode=data.mode;
    controls?.setMode(data.mode);
  }
}

if(parentOrigin) {
  document.documentElement.classList.add('embedded');
  $('rooms-picker').open=false;
  window.addEventListener('message',event=>{
    if(event.source===window.parent&&event.origin===parentOrigin) fromParent(event.data);
  });
}

function askParent(hash) {
  return new Promise((resolve,reject)=>{
    if(!parentOrigin||!Contract.HASH.test(hash||'')) return reject(Error('Expected a selected house'));
    const timeout=setTimeout(()=>finish(null,Error('No selected house received')),6500);
    function finish(selection,error) {
      clearTimeout(timeout);
      window.removeEventListener('message',receive);
      if(error) reject(error); else resolve(selection);
    }
    function receive(event) {
      if(event.source!==window.parent||event.origin!==parentOrigin||event.data?.type!=='irge-view-load') return;
      finish(event.data.selection);
    }
    window.addEventListener('message',receive);
    window.parent.postMessage({type:'irge-view-request',hash},parentOrigin);
  });
}

function data(id) {
  const element=$(`asset-${id}`);
  const uri=element.textContent.trim();
  element.textContent='';
  if(!uri) return null;
  const match=/^data:([^;,]+);base64,([A-Za-z0-9+/]+=*)$/.exec(uri);
  if(!match) throw Error(`Invalid embedded asset: ${id}`);
  const raw=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(match[2]):Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
  return {bytes:raw.buffer,type:match[1]};
}

async function input() {
  if(!embedded) {
    sourceHash=expected;
    const selection=await askParent(expected);
    const fetchAsset=referenceAssets?(url,options)=>fetch(url,{...options,headers:{'X-IRGE-Assets':'reference'}}):fetch;
    const transfer=new AbortController();
    const stop=()=>transfer.abort();
    window.addEventListener('pagehide',stop,{once:true});
    let timer=setTimeout(stop,25000);
    let lastReport=-Infinity;
    try {
      const bundle=await Contract.readSelection(selection,expected,transfer.signal,fetchAsset,(loaded,total)=>{
        clearTimeout(timer);
        timer=setTimeout(stop,25000);
        const now=performance.now();
        if(now-lastReport>=150||loaded===total) {
          lastReport=now;
          progress('model',loaded,total);
        }
      },expectedAssetVersion);
      detailedVersion=bundle.assetVersion;
      return bundle;
    } finally {
      clearTimeout(timer);
      stop();
      window.removeEventListener('pagehide',stop);
    }
  }
  const element=$('house-data');
  const spec=JSON.parse(element.textContent);
  element.textContent='';
  sourceHash=spec.hash;
  const house=await Contract.verifySpec(spec,expected??sourceHash,{legacy:true});
  const model=data('base').bytes;
  const roof=data('roof').bytes;
  const query=new URLSearchParams(location.search);
  const marker=$('concept-identity').textContent;
  if(marker || query.has('revision') || query.has('previewVersion')) {
    const identity=await Contract.verifyConcept(JSON.parse(marker || 'null'),house,model,roof);
    if((query.has('revision')&&query.get('revision')!==identity.revisionId)||
        (query.has('previewVersion')&&query.get('previewVersion')!==identity.assetVersion)) throw Error('Stale architecture revision');
    conceptIdentity=identity;
  }
  return {house,model,roof,atlas:data('atlas'),sky:data('sky')};
}

async function loadTexture(texture, srgb=true) {
  const url=URL.createObjectURL(new Blob([texture.bytes],{type:texture.type}));
  try {
    const tex=await new T.TextureLoader().loadAsync(url);
    if(srgb) tex.colorSpace=T.SRGBColorSpace;
    return tex;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function addSite(scene,spec) {
  const p=spec.p;
  const [w,d]=[p.width,p.depth];
  const ground=new T.Mesh(new T.PlaneGeometry(w+10,d+10),new T.MeshBasicMaterial({color:'#8a8c68'}));
  ground.rotation.x=-Math.PI/2;
  ground.position.set(w/2,-.273,-d/2);
  scene.add(ground);
  const door=p.openings.find(o=>o.kind==='entrance');
  const yaw=Navigation.entrance(p).yaw;
  const center=(door.from+door.to)/2;
  const pathGeometry=new T.BoxGeometry(1.27,.10,.58);
  const pavers=['#bdb4a5','#b6ada0'].map(color=>new T.MeshBasicMaterial({color}));
  for(let i=0;i<10;i++) {
    const path=new T.Mesh(pathGeometry,pavers[i%2]);
    const c=.295+i*.61;
    path.position.set((door.axis==='x'?center:door.fixed)-Math.sin(yaw)*c,-.19,
      -(door.axis==='x'?door.fixed:center)+Math.cos(yaw)*c);
    path.rotation.y=-yaw;
    scene.add(path);
  }
}

function addGlass(scene,spec,physical=false) {
  // Lightmapped scenes are lit physically: glazing is a thin, nearly clear reflector instead of a tint.
  const glass=physical
    ?new T.MeshStandardMaterial({color:'#e9f0f0',roughness:.04,metalness:0,transparent:true,opacity:.16,depthWrite:false,envMapIntensity:1.4})
    :new T.MeshBasicMaterial({color:'#acbec4',transparent:true,opacity:.1,depthWrite:false});
  for(const b of spec.walls.filter(x=>x.name==='window-glass')) {
    const dimensions=b.d>b.w?[.014,b.h,b.d]:[b.w,b.h,.014];
    const panel=new T.Mesh(new T.BoxGeometry(...dimensions),glass);
    panel.position.set(b.x+b.w/2,b.z+b.h/2,-b.y-b.d/2);
    scene.add(panel);
  }
}

// Lightmapped PBR bundles (export_pbr.py): the atlas carries baked direct+indirect light only, materials stay
// physically based. Diffuse ambient from the environment is removed so baked light is not counted twice;
// the environment still supplies specular reflections.
const noAmbientIBL=T.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );','');
const MAPS=['map','normalMap','roughnessMap','metalnessMap','emissiveMap','alphaMap','aoMap'];

function materialTextures(roots) {
  const textures=new Set();
  for(const root of roots) root.traverse(object=>{
    if(!object.isMesh||!object.visible) return;
    for(const material of [object.material].flat()) {
      for(const key of MAPS) if(material[key]) textures.add(material[key]);
    }
  });
  return [...textures];
}

async function limitTextures(textures,limit) {
  const sources=new Set(textures.map(texture=>texture.source));
  for(const source of sources) {
    const image=source.data;
    const long=Math.max(image?.width,image?.height);
    if(!(long>limit)) continue;
    try {
      source.data=await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.width*limit/long)),
        resizeHeight:Math.max(1,Math.round(image.height*limit/long)),resizeQuality:'high',
        colorSpaceConversion:'none',premultiplyAlpha:'none'});
    } catch {continue;}
    source.needsUpdate=true;
  }
}

function estimateTextures(textures) {
  const unique=new Map();
  for(const texture of textures) {
    const key=`${texture.source.uuid}/${texture.colorSpace}/${texture.generateMipmaps}`;
    const {width,height}=texture.image??{};
    if(width&&height) unique.set(key,4*width*height*(texture.generateMipmaps?4/3:1));
  }
  return Math.round([...unique.values()].reduce((sum,bytes)=>sum+bytes,0)/1048576);
}

function upward(object,key) {
  for(let node=object;node;node=node.parent) if(node.userData[key]!==undefined) return node.userData[key];
  return undefined;
}

function lightmapMaterial(material,lightMap,scale,anisotropy,done) {
  if(done.has(material)) return material;
  done.add(material);
  material.lightMap=lightMap;
  material.lightMapIntensity=scale*Math.PI;
  material.aoMap=null;   // the bake already holds occlusion
  for(const key of MAPS) if(material[key]) material[key].anisotropy=anisotropy;
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',noAmbientIBL);
  };
  material.customProgramCacheKey=()=>'irge-lightmap-v1';
  material.needsUpdate=true;
  return material;
}

function prepareLightmapped(renderer,scene,roots,light) {
  const anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  light.flipY=false;
  light.channel=1;
  // Islands are packed tightly; mip levels would blend neighbouring islands into dark seams.
  light.generateMipmaps=false;
  light.minFilter=T.LinearFilter;
  const done=new Set();
  let sky=null;
  for(const root of roots) root.traverse(o=>{
    if(!o.isMesh) return;
    if(upward(o,'irgeRole')==='sky') {
      sky={map:o.material.map,scale:upward(o,'irgeSkyScale')??1};
      o.visible=false;
      return;
    }
    const scale=upward(o,'irgeLightmapScale');
    if(upward(o,'irgeSurface')!=='lightmap'||!Number.isFinite(scale)) return;
    if(!o.geometry.attributes.uv1) throw Error('Lightmapped mesh without TEXCOORD_1');
    o.material=Array.isArray(o.material)?o.material.map(m=>lightmapMaterial(m,light,scale,anisotropy,done))
      :lightmapMaterial(o.material,light,scale,anisotropy,done);
  });
  renderer.toneMapping=T.AgXToneMapping;
  if(sky?.map) {
    sky.map.mapping=T.EquirectangularReflectionMapping;
    sky.map.colorSpace=T.SRGBColorSpace;
    scene.background=sky.map;
    scene.backgroundIntensity=sky.scale;
    scene.environment=sky.map;
    scene.environmentIntensity=sky.scale;
  }
  return sky;
}

// Interiors are captured once from their own baked light: floors then reflect the room instead of the open
// sky, and props that carry no lightmap (plants, decor, mirrors) receive light that matches the bake.
function captureRoomProbe(renderer,scene,room) {
  const pmrem=new T.PMREMGenerator(renderer);
  const target=new T.WebGLCubeRenderTarget(mobile?64:128,{type:T.HalfFloatType});
  const cube=new T.CubeCamera(.05,60,target);
  try {
    cube.position.set(room.x+room.w/2,1.35,-(room.y+room.d/2));
    cube.updateMatrixWorld(true);
    cube.update(renderer,scene);
    if(renderer.getContext().isContextLost()) throw Error('WebGL context lost during probe capture');
    const surface=pmrem.fromCubemap(target.texture);
    return {map:surface.texture,scale:1,surface};
  } finally {target.dispose();pmrem.dispose();}
}

function collidersIn(root) {
  const bounds=[];
  root.updateMatrixWorld(true);
  root.traverse(node=>{
    if(node.userData.irgeCollider!==true) return;
    node.visible=false;
    const box=new T.Box3().setFromObject(node);
    // The graphics exporter writes a meshless unit cube marker with half-extents in its scale.
    if(box.isEmpty()&&!node.children.length) box.set(new T.Vector3(-1,-1,-1),new T.Vector3(1,1,1)).applyMatrix4(node.matrixWorld);
    const {min,max}=box;
    if(min.y<1.54&&max.y>.12&&max.x>min.x&&max.z>min.z) {
      bounds.push({x:min.x,y:-max.z,w:max.x-min.x,d:max.z-min.z});
    }
  });
  return bounds.length?bounds:null;
}

async function sceneAssets(renderer,scene,bundle) {
  const {house,model,roof,illumination,atlas,sky}=bundle;
  const glb=Contract.inspectGLB(model);
  Contract.inspectGLB(roof);
  progress('materials');
  const loader=new GLTFLoader();
  const [main,cover,light,background]=await Promise.all([
    loader.parseAsync(model,''),loader.parseAsync(roof,''),
    illumination||atlas?loadTexture(atlas??{bytes:illumination,type:'image/png'}):null,
    sky?loadTexture(sky):null,
  ]);
  const colliders=collidersIn(main.scene);
  const usesNative=object=>{
    for(let node=object;node;node=node.parent) {
      if(node.userData.irgeSurface==='gltf') return true;
    }
    return false;
  };
  if(background) {
    background.mapping=T.EquirectangularReflectionMapping;
    scene.background=background;
    scene.environment=background;
    scene.environmentIntensity=.42;
  }
  const roles=new Set(glb.nodes?.map(node=>node.extras?.irgeRole));
  const lightmapped=Boolean(glb.nodes?.some(node=>node.extras?.irgeSurface==='lightmap'));
  let skyEnv=null;
  if(!roles.has('site')) addSite(scene,house);
  if(!roles.has('glass')) addGlass(scene,house,lightmapped);
  if(lightmapped&&mobile) await limitTextures(materialTextures([main.scene,cover.scene]),materialTextureLimit);
  progress('lighting');
  if(lightmapped) {
    if(!light) throw Error('Lightmapped bundle without illumination');
    skyEnv=prepareLightmapped(renderer,scene,[main.scene,cover.scene],light);
  } else {
    scene.add(new T.HemisphereLight('#eef7ff','#625b43',1.65));
    const sun=new T.DirectionalLight('#ffe8ca',2.1);
    sun.position.set(4,6,9);
    scene.add(sun);
  }
  if(light&&!lightmapped) {
    light.flipY=false;
    light.anisotropy=Math.min(6,renderer.capabilities.getMaxAnisotropy());
    const baked=new T.MeshBasicMaterial({map:light});
    main.scene.traverse(o=>{if(o.isMesh&&!usesNative(o)) o.material=baked;});
    const fascia=new T.MeshBasicMaterial({color:'#4c4b44'});
    // The legacy roof and ceiling share a lower plane. Prefer the interior finish without moving either mesh.
    const ceiling=new T.MeshBasicMaterial({color:'#dfd2be',polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
    cover.scene.traverse(o=>{
      if(o.isMesh&&!usesNative(o)) o.material=o.name.includes('roof')?fascia:ceiling;
    });
  }
  scene.add(main.scene,cover.scene);
  const native=glb.nodes?.some(node=>node.extras?.irgeSurface==='gltf');
  const textures=lightmapped?estimateTextures([...materialTextures([main.scene,cover.scene]),light,...(skyEnv?.map?[skyEnv.map]:[])]):null;
  return {roof:cover.scene,colliders,lightmapped,native,sky:skyEnv,textures};
}

// Eye adaptation for lightmapped scenes: interiors receive a fraction of the daylight outside.
const EXPOSURE={outside:.92,inside:1.75};

function createViewer(renderer,scene,spec,{roof,colliders,lightmapped,native,sky,textures}) {
  const nav=Navigation.createNavigation(spec,colliders,{roomFraming:lightmapped||native,legacyFurniture:!native});
  const probes=new Map();
  const plan=spec.p;
  const w=plan.width,d=plan.depth,h=plan.height;
  const stage=$('stage');
  const map=$('map');
  const camera=new T.PerspectiveCamera(55,1,.037,120);
  const ortho=new T.OrthographicCamera(-8,8,8,-8,.1,100);
  const orbit=new OrbitControls(camera,canvas);
  orbit.enableDamping=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  orbit.dampingFactor=.10;
  orbit.enablePan=false;
  orbit.minDistance=Math.max(4,Math.min(w,d)*.52);
  orbit.maxDistance=Math.max(32,Math.hypot(w,d)*3.2);
  orbit.maxPolarAngle=Math.PI/2.05;
  const eye=1.60;
  const speed=1.68;
  let flightSpeed=1,liftSpeed=0,turnSpeed=0;
  const orbitPositions=new Map();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const keys={KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',KeyQ:'q',KeyE:'e',
    ArrowUp:'w',ArrowDown:'s',ArrowLeft:'q',ArrowRight:'e',ShiftLeft:'boost',ShiftRight:'boost',Space:'up',KeyC:'down'};
  const down=new Map(),touch=new Map(),touchStarted=new Map();
  const poses=plan.rooms.map((_,i)=>nav.pose(i));
  const roomPicker=$('rooms-picker');
  const roomSummary=roomPicker.querySelector('summary');
  const touchButtons=[...document.querySelectorAll('[data-walk]')];
  const living=plan.rooms.findIndex(r=>r.t==='living');
  const [x,y,startYaw,startPitch]=nav.pose(-1);
  let pos=[x,y],yaw=startYaw,pitch=startPitch,mode='walk',roofOn=true;
  let flightPosition=[w*.75,h+4,-d*.55],walkAngles=[yaw,pitch];
  let flightAngles=[Math.atan2(w/2-flightPosition[0],d/2-flightPosition[2]),-.47];
  const moves=()=>mode==='walk'||mode==='fly';
  let current=-2,journey=null,velocity=[0,0],drag=null,locked=false;
  let raf=0,last=0,restoreTimer=0,lost=false,ready=false,frames=0,firstFrameMs=null;
  let viewportWidth=0,viewportHeight=0,cut=null;

  function roomEnvironment(index) {
    if(!sky?.map||index<0) return sky;
    if(probes.has(index)) {
      const probe=probes.get(index);
      probes.delete(index);
      probes.set(index,probe);
      return probe;
    }
    const wasVisible=roof.visible,exposure=renderer.toneMappingExposure;
    roof.visible=true;
    scene.environment=sky.map;scene.environmentIntensity=sky.scale;
    renderer.toneMappingExposure=1;
    try {
      const probe=captureRoomProbe(renderer,scene,plan.rooms[index]);
      probes.set(index,probe);
      if(probes.size>roomProbeLimit) {
        const oldest=probes.keys().next().value;
        probes.get(oldest).surface.dispose();
        probes.delete(oldest);
      }
      return probe;
    } finally {
      renderer.toneMappingExposure=exposure;
      roof.visible=wasVisible;
    }
  }

  function drawSoon() {
    if(!raf&&!lost&&!document.hidden) raf=requestAnimationFrame(frame);
  }

  function scheduleResize() {
    const width=stage.clientWidth,height=stage.clientHeight;
    if(!width||!height) return;
    if(width!==viewportWidth||height!==viewportHeight) {
      viewportWidth=width;viewportHeight=height;
      renderer.setSize(width,height,false);
    }
    camera.aspect=width/height;
    camera.fov=mode==='walk'&&camera.aspect<.80?64:55;
    camera.updateProjectionMatrix();
    const span=Math.max(d*1.15,w/camera.aspect*1.17)*.5;
    ortho.left=-span*camera.aspect;ortho.right=span*camera.aspect;
    ortho.top=span;ortho.bottom=-span;
    ortho.updateProjectionMatrix();
    drawSoon();
  }

  function zone() {
    const index=nav.roomAt(pos);
    if(index===current) return;
    current=index;
    $('place').textContent=index<0?'Перед домом':plan.rooms[index].n;
    [...map.children].forEach((button,i)=>{
      button.classList.toggle('current',i===index);
      if(i===index) button.setAttribute('aria-current','location');
      else button.removeAttribute('aria-current');
    });
    showGuide();
  }

  function showGuide() {
    $('go').hidden=mode!=='walk'||living<0||(!journey&&current>=0&&plan.rooms[current].t!=='hall');
  }

  function stopGuide() {
    if(!journey) return;
    journey=null;
    $('go').textContent='Пройти в гостиную';
    showGuide();
  }

  function clearTouch() {
    for(const button of touchButtons) delete button.dataset.held;
    touch.clear();touchStarted.clear();
  }

  function stopInput() {
    down.clear();clearTouch();velocity=[0,0];drag=null;
    liftSpeed=0;turnSpeed=0;
    last=0;
  }

  function softenCut() {
    if(reduced) return;
    cut?.cancel();
    cut=canvas.animate?.([{opacity:.58},{opacity:1}],{duration:210,easing:'ease-out'});
  }

  function alignRoom(i) {
    const pose=i<0?nav.pose(i):poses[i];
    if(!pose) return;
    stopGuide();stopInput();
    pos=pose.slice(0,2);yaw=pose[2];pitch=pose[3];
    zone();drawSoon();
  }

  function setMode(request) {
    const next=request==='exterior'||request==='dollhouse'?'aerial':request;
    if(!['walk','aerial','plan','fly'].includes(next)) return;
    const changed=mode!==next;
    const previousRoof=roofOn;
    if(mode==='aerial')orbitPositions.set(roofOn,camera.position.clone());
    stopInput();stopGuide();
    if(document.pointerLockElement===canvas) document.exitPointerLock?.();
    if(request==='exterior') roofOn=true;
    if(request==='dollhouse') roofOn=false;
    if(changed&&mode==='walk')walkAngles=[yaw,pitch];
    if(changed&&mode==='fly')flightAngles=[yaw,pitch];
    mode=next;
    if(changed&&mode==='walk')[yaw,pitch]=walkAngles;
    if(changed&&mode==='fly'){
      [yaw,pitch]=flightAngles;
      $('place').textContent='Свободный полёт';
    }
    orbit.enabled=mode==='aerial';
    orbit.target.set(w/2,h*.32,-d/2);
    if(mode==='aerial') {
      if(parentOrigin&&!changed&&previousRoof!==roofOn) {
        // Keep the side of the house the customer chose. Only the elevation changes for a clearer cutaway.
        const offset=camera.position.clone().sub(orbit.target);
        const saved=orbitPositions.get(roofOn);
        camera.position.y=saved?.y??(orbit.target.y+
          Math.max(offset.y,Math.hypot(offset.x,offset.z)*.62));
      } else if(changed||request==='exterior'||request==='dollhouse'){
        const aspect=stage.clientWidth/Math.max(1,stage.clientHeight);
        const scale=Math.max(1,1.10/Math.max(.37,aspect));
        const offset=roofOn?[w*.57,Math.max(h+1,d*.47),d*1.18]:[w*.86,d*1.11,d*.94];
        const saved=orbitPositions.get(roofOn);
        if(saved)camera.position.copy(saved);
        else camera.position.copy(orbit.target).add(new T.Vector3(...offset).multiplyScalar(scale));
      }
      orbit.update();
      $('place').textContent=roofOn?'Объём дома':'Дом без крыши';
    }
    if(mode==='plan') {
      ortho.position.set(w/2,Math.max(w,d)+12,-d/2);
      ortho.up.set(0,0,-1);
      ortho.lookAt(w/2,0,-d/2);
      $('place').textContent='План дома';
    }
    if(mode==='walk') {current=-2;zone();}
    document.body.dataset.mode=mode;
    document.querySelectorAll('[data-mode-button]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.modeButton===mode));
    });
    $('roof').hidden=mode!=='aerial';
    showGuide();
    $('lock').hidden=!moves()||!canvas.requestPointerLock;
    $('roof').textContent=roofOn?'Снять крышу':'Показать крышу';
    roof.visible=mode==='walk'||mode==='fly'||(mode==='aerial'&&roofOn);
    if(changed||previousRoof!==roofOn)softenCut();
    scheduleResize();
  }

  function guide() {
    if(journey) {stopGuide();return;}
    const points=nav.path(pos,living);
    if(!points||points.length<2) return;
    stopInput();
    journey={points,leg:1,target:poses[living],pace:0};
    $('go').textContent='Остановиться';
    drawSoon();
  }

  function moveGuide(dt) {
    const {points,target}=journey;
    const final=points.length-1;
    let leg=journey.leg;
    let [tx,ty]=points[leg];
    let remaining=Math.hypot(tx-pos[0],ty-pos[1]);
    const cruise=leg===final?Math.min(speed,Math.max(.20,remaining*2.7)):speed;
    const blend=reduced?1:1-Math.exp(-dt*6);
    journey.pace+=(cruise-journey.pace)*blend;
    let step=journey.pace*dt;
    while(leg<final&&remaining<=step) {
      pos=points[leg].slice();
      step-=remaining;
      leg++;
      [tx,ty]=points[leg];
      remaining=Math.hypot(tx-pos[0],ty-pos[1]);
    }
    journey.leg=leg;
    const dx=tx-pos[0],dy=ty-pos[1];
    const fraction=remaining<=step?1:step/remaining;
    pos=[pos[0]+dx*fraction,pos[1]+dy*fraction];
    const faceTarget=leg===final&&remaining<.8;
    const angle=faceTarget?target[2]:Math.atan2(dx,dy);
    const delta=angle-yaw;
    yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*blend;
    pitch+=((faceTarget?target[3]:-.035)-pitch)*blend;
    if(leg===final&&fraction===1&&Math.abs(Math.sin(target[2]-yaw))<.025&&Math.cos(target[2]-yaw)>.95) stopGuide();
  }

  function movePlayer(dt) {
    if(journey) {moveGuide(dt);return;}
    const held=[...down.values(),...touch.values()];
    const has=key=>held.includes(key);
    const flying=mode==='fly';
    const f=+has('w')-+has('s'),s=+has('d')-+has('a'),lift=flying?+has('up')-+has('down'):0;
    const scale=speed*(flying?2.6*flightSpeed:1)*(has('boost')?1.37:1)/Math.max(1,Math.hypot(f,s,lift));
    const turn=(+has('e')-+has('q'))*1.60;
    turnSpeed+=(turn-turnSpeed)*(reduced?1:1-Math.exp(-dt*(turn?17:23)));
    if(!turn&&Math.abs(turnSpeed)<.01)turnSpeed=0;
    yaw+=turnSpeed*dt;
    const forward=f*(flying?Math.cos(pitch):1);
    const vx=(Math.sin(yaw)*forward+Math.cos(yaw)*s)*scale;
    const vy=(Math.cos(yaw)*forward-Math.sin(yaw)*s)*scale;
    const k=reduced?1:1-Math.exp(-dt*(f||s?13:22));
    velocity[0]+=(vx-velocity[0])*k;velocity[1]+=(vy-velocity[1])*k;
    if(!f&&!s&&Math.hypot(...velocity)<.008) velocity=[0,0];
    if(flying){
      const cap=T.MathUtils.clamp;
      const vertical=(lift*.72+f*Math.sin(pitch))*scale;
      liftSpeed+=(vertical-liftSpeed)*(reduced?1:1-Math.exp(-dt*(vertical?11:19)));
      if(!vertical&&Math.abs(liftSpeed)<.01)liftSpeed=0;
      flightPosition=[
        cap(flightPosition[0]+velocity[0]*dt,-w,w*2),
        cap(flightPosition[1]+liftSpeed*dt,eye,h+18),
        cap(flightPosition[2]+velocity[1]*dt,-d,d*2)
      ];
    }else pos=nav.move(pos,velocity[0]*dt,velocity[1]*dt);
  }

  function frame(ms) {
    raf=0;
    if(lost||document.hidden) return;
    const dt=last?Math.min(.10,(ms-last)/1000):1/60;
    last=ms;
    if(moves()) {
      movePlayer(dt);
      if(mode==='walk'){
        zone();camera.position.set(pos[0],eye,-pos[1]);
      }else camera.position.set(flightPosition[0],flightPosition[1],-flightPosition[2]);
      camera.rotation.set(pitch,-yaw,0,'YXZ');
    } else if(mode==='aerial') orbit.update();
    let adapting=false;
    if(lightmapped) {
      const room=mode==='walk'?current:mode==='fly'&&flightPosition[1]<h?nav.roomAt([flightPosition[0],flightPosition[2]]):-1;
      const target=room>=0?EXPOSURE.inside:EXPOSURE.outside;
      const now=renderer.toneMappingExposure;
      renderer.toneMappingExposure=reduced||!frames?target:now+(target-now)*(1-Math.exp(-dt*2.6));
      adapting=Math.abs(target-renderer.toneMappingExposure)>.004;
      let env;
      try {env=roomEnvironment(room);}
      catch(error) {
        if(renderer.getContext().isContextLost()) return;
        console.warn('IRGE 3D:',error.message);
        failScene();
        return;
      }
      if(env?.map&&scene.environment!==env.map) {scene.environment=env.map;scene.environmentIntensity=env.scale;}
    }
    renderer.render(scene,mode==='plan'?ortho:camera);
    if(renderer.getContext().isContextLost()) return;
    frames++;
    if(!ready) {
      ready=true;
      firstFrameMs??=Math.round(performance.now()-clockStart);
      document.body.dataset.ready='true';
      loading.hidden=true;
      report('ready');
    }
    if(adapting||(moves()&&(journey||down.size||touch.size||liftSpeed||turnSpeed||velocity.some(Boolean)))) drawSoon();
    if(!raf) last=0;
  }

  function turn(dx,dy) {
    yaw+=dx*.0034;
    pitch=T.MathUtils.clamp(pitch-dy*.0031,-1.32,1.32);
    drawSoon();
  }

  map.style.aspectRatio=w+'/'+d;
  plan.rooms.forEach((r,i)=>{
    const button=document.createElement('button');
    button.type='button';button.dataset.i=i;
    if(!parentOrigin) {
      button.style.left=(r.x/w*100)+'%';
      button.style.top=(100-(r.y+r.d)/d*100)+'%';
      button.style.width=(r.w/w*100)+'%';
      button.style.height=(r.d/d*100)+'%';
      button.style.background=r.color;
    }
    button.textContent=parentOrigin?r.n:
      ({'Распределительный холл':'Холл','Семейный санузел':'Ванная','Гостевой санузел':'Санузел'}[r.n]||r.n);
    button.setAttribute('aria-label',r.n);
    button.disabled=!poses[i];
    button.onclick=()=>{
      setMode('walk');alignRoom(i);softenCut();reportNavigation('walk');
      if(parentOrigin) roomPicker.open=false;
      canvas.focus({preventScroll:true});
    };
    map.append(button);
  });

  const area=plan.area??plan.rooms.reduce((sum,r)=>sum+r.w*r.d,0);
  const title=`${new Intl.NumberFormat('ru',{maximumFractionDigits:2}).format(area)} м²`;
  $('house-title').textContent=`Лаборатория · дом ${title}`;
  $('house-size').textContent=`${title} · один этаж`;
  $('house-summary').textContent=`Спальни: ${plan.rooms.filter(r=>r.t==='bed').length}. Санузлы: ${plan.rooms.filter(r=>r.t==='bath').length}.`;
  document.title=`IRGE · Живой 3D, дом ${title}`;

  orbit.addEventListener('change',drawSoon);
  new ResizeObserver(scheduleResize).observe(stage);
  if(parentOrigin) {
    roomPicker.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||!roomPicker.open) return;
      event.preventDefault();
      roomPicker.open=false;
      roomSummary.focus({preventScroll:true});
    });
    canvas.addEventListener('pointerdown',()=>{roomPicker.open=false;});
  }
  window.addEventListener('blur',()=>{stopInput();stopGuide();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stopInput();stopGuide();}
    else drawSoon();
  });
  canvas.addEventListener('blur',()=>{down.clear();velocity=[0,0];});
  canvas.addEventListener('wheel',event=>{
    if(mode!=='fly')return;
    event.preventDefault();
    flightSpeed=T.MathUtils.clamp(flightSpeed*Math.exp(-event.deltaY*.0012),.38,3.2);
    $('place').textContent=`Свободный полёт · ${flightSpeed.toFixed(1)}×`;
  },{passive:false});
  for(const surface of [stage,roomPicker,$('reset'),$('go')]) {
    for(const type of ['contextmenu','selectstart','dragstart']) {
      surface.addEventListener(type,event=>event.preventDefault());
    }
  }
  canvas.addEventListener('pointerdown',event=>{
    if(!moves()||locked||drag||event.button!==0) return;
    if(event.pointerType!=='mouse'&&event.cancelable) event.preventDefault();
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    if(event.pointerType==='mouse') canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    stopGuide();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId||!moves()) return;
    const scale=event.pointerType==='touch'?Math.min(1.65,550/Math.max(320,viewportWidth)):1;
    turn((drag.x-event.clientX)*scale,(drag.y-event.clientY)*scale);
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(type,event=>{if(drag?.id===event.pointerId) drag=null;});
  }
  document.addEventListener('pointerlockchange',()=>{
    locked=document.pointerLockElement===canvas;
    $('lock').dataset.locked=String(locked);
    $('lock').textContent=locked?'Esc · отпустить мышь':'Захватить мышь';
    stopInput();
    if(locked) canvas.focus({preventScroll:true});
  });
  document.addEventListener('mousemove',event=>{
    if(locked&&moves()) {stopGuide();turn(event.movementX,event.movementY);}
  });
  $('lock').onclick=()=>{
    if(locked) {document.exitPointerLock?.();return;}
    try {Promise.resolve(canvas.requestPointerLock()).catch(()=>canvas.focus({preventScroll:true}));}
    catch {canvas.focus({preventScroll:true});}
  };
  canvas.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!locked){reportNavigation('exit');return;}
    const key=keys[event.code];
    if(!moves()||!key||(mode!=='fly'&&['up','down'].includes(key))||event.ctrlKey||event.altKey||event.metaKey) return;
    if(key!=='boost') event.preventDefault();
    stopGuide();down.set(event.code,key);drawSoon();
  });
  window.addEventListener('keyup',event=>down.delete(event.code));
  touchButtons.forEach(button=>{
    button.addEventListener('pointerdown',event=>{
      if(!moves()||event.button!==0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if(parentOrigin) roomPicker.open=false;
      touch.set(event.pointerId,button.dataset.walk);
      touchStarted.set(event.pointerId,performance.now());
      button.dataset.held='true';
      stopGuide();drawSoon();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(type,event=>{
      const started=touchStarted.get(event.pointerId);
      if(started===undefined) return;
      if(type==='pointerup'&&performance.now()-started<95) movePlayer(.075);
      touch.delete(event.pointerId);touchStarted.delete(event.pointerId);
      if(![...touch.values()].includes(button.dataset.walk)) delete button.dataset.held;
      if(type!=='pointerup'&&!touch.size) {velocity=[0,0];liftSpeed=0;}
    });
    button.addEventListener('click',event=>{
      if(event.detail!==0||!moves()) return;
      touch.set(-1,button.dataset.walk);movePlayer(.19);touch.delete(-1);drawSoon();
    });
  });
  document.querySelectorAll('[data-mode-button]').forEach(button=>button.onclick=()=>setMode(button.dataset.modeButton));
  $('roof').onclick=()=>setMode(roofOn?'dollhouse':'exterior');
  $('reset').onclick=()=>{setMode('walk');alignRoom(-1);reportNavigation('walk');canvas.focus({preventScroll:true});};
  $('go').onclick=()=>{guide();canvas.focus({preventScroll:true});};
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();lost=true;ready=false;
    cancelAnimationFrame(raf);raf=0;stopInput();stopGuide();
    delete document.body.dataset.ready;
    retryScene.hidden=true;
    loading.textContent='Восстанавливаем 3D-сцену…';loading.hidden=false;
    clearTimeout(restoreTimer);
    restoreTimer=setTimeout(failScene,5000);
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    clearTimeout(restoreTimer);
    try {
      for(const probe of probes.values()) probe.surface.dispose();
      probes.clear();
      if(sky?.map) {scene.environment=sky.map;scene.environmentIntensity=sky.scale;}
      lost=false;retryScene.hidden=true;loading.textContent=waitMessage;drawSoon();
    } catch {
      failScene();
    }
  });
  window.__irgeView=()=>({mode,position:[...pos],yaw,pitch,room:nav.roomAt(pos),roofVisible:roof.visible,
    ready,source:spec.hash,frames,firstFrameMs,camera:camera.position.toArray(),colliderCount:colliders?.length??0,
    ...(conceptIdentity&&{revisionId:conceptIdentity.revisionId,assetVersion:conceptIdentity.assetVersion}),
    lightmapped:Boolean(lightmapped),probes:probes.size,probeRooms:lightmapped&&sky?.map?plan.rooms.length:0,exposure:renderer.toneMappingExposure,memory:{...renderer.info.memory},
    mobile,flightSpeed,materialTextureLimit:mobile&&lightmapped?materialTextureLimit:null,estimatedTextureMiB:textures,estimatedProbeMiB:Math.round([...probes.values()].reduce((sum,{surface})=>sum+8*surface.width*surface.height,0)/1048576),
    drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles});
  setMode(requestedMode??'walk');
  if(!parentOrigin) canvas.focus({preventScroll:true});
  return {setMode(mode){setMode(mode);if(moves()) canvas.focus({preventScroll:true});}};
}

async function start() {
  const bundle=await input();
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,mobile?1.25:1.6));
  const scene=new T.Scene();scene.background=new T.Color('#a5b4ba');
  try {
    const media=await sceneAssets(renderer,scene,bundle);
    if(renderer.getContext().isContextLost()) throw Error('WebGL context lost before the first frame');
    progress('final');
    controls=createViewer(renderer,scene,bundle.house,media);
  } catch(error) {
    renderer.dispose();
    throw error;
  }
}

start().catch(error=>{
  failScene();
  console.warn('IRGE 3D:',error.message);
});
