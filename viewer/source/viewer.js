import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import Navigation from './navigation.cjs';
import Contract from './contract.cjs';

const $=id=>document.getElementById(id);
const canvas=$('screen');
const loading=$('loading');
const parentOrigin=window.parent!==window&&/^https?:$/.test(location.protocol)?location.origin:null;
const expected=new URLSearchParams(location.search).get('hash');
const embedded=Boolean($('house-data').textContent.trim());
const waitMessage='Открываю 3D-сцену…';
const failedMessage='3D-сцена недоступна. Откройте технический вид или попробуйте ещё раз.';
const clockStart=performance.now();
let sourceHash=null;
let controls=null;
let requestedMode=null;

function report(state) {
  if(parentOrigin) window.parent.postMessage({type:'irge-view-status',state,hash:sourceHash},parentOrigin);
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
  const uri=$(`asset-${id}`).textContent.trim();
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
    return Contract.readSelection(selection,expected,AbortSignal.timeout(15000));
  }
  const spec=JSON.parse($('house-data').textContent);
  sourceHash=spec.hash;
  const house=await Contract.verifySpec(spec,expected??sourceHash,{legacy:true});
  const model=data('base').bytes;
  const roof=data('roof').bytes;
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

function addGlass(scene,spec) {
  const glass=new T.MeshBasicMaterial({color:'#acbec4',transparent:true,opacity:.1,depthWrite:false});
  for(const b of spec.walls.filter(x=>x.name==='window-glass')) {
    const dimensions=b.d>b.w?[.014,b.h,b.d]:[b.w,b.h,.014];
    const panel=new T.Mesh(new T.BoxGeometry(...dimensions),glass);
    panel.position.set(b.x+b.w/2,b.z+b.h/2,-b.y-b.d/2);
    scene.add(panel);
  }
}

function collidersIn(root) {
  const bounds=[];
  root.updateMatrixWorld(true);
  root.traverse(node=>{
    if(node.userData.irgeCollider!==true) return;
    node.visible=false;
    const {min,max}=new T.Box3().setFromObject(node);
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
  if(!roles.has('site')) addSite(scene,house);
  if(!roles.has('glass')) addGlass(scene,house);
  scene.add(new T.HemisphereLight('#eef7ff','#625b43',1.65));
  const sun=new T.DirectionalLight('#ffe8ca',2.1);
  sun.position.set(4,6,9);
  scene.add(sun);
  if(light) {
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
  return {roof:cover.scene,colliders};
}

function createViewer(renderer,scene,spec,{roof,colliders}) {
  const nav=Navigation.createNavigation(spec,colliders);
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
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const keys={KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',KeyQ:'q',KeyE:'e',
    ArrowUp:'w',ArrowDown:'s',ArrowLeft:'q',ArrowRight:'e',ShiftLeft:'boost',ShiftRight:'boost',Space:'up',KeyC:'down'};
  const down=new Map(),touch=new Map();
  const poses=plan.rooms.map((_,i)=>nav.pose(i));
  const living=plan.rooms.findIndex(r=>r.t==='living');
  const [x,y,startYaw,startPitch]=nav.pose(-1);
  let pos=[x,y],yaw=startYaw,pitch=startPitch,mode='walk',roofOn=true;
  let flightPosition=[w*.75,h+4,-d*.55],walkAngles=[yaw,pitch];
  const moves=()=>mode==='walk'||mode==='fly';
  let current=-2,journey=null,velocity=[0,0],drag=null,locked=false;
  let raf=0,last=0,restoreTimer=0,lost=false,ready=false,frames=0,firstFrameMs=null;
  let viewportWidth=0,viewportHeight=0;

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
    [...map.children].forEach((button,i)=>button.classList.toggle('current',i===index));
  }

  function stopGuide() {
    if(!journey) return;
    journey=null;
    $('go').textContent='Пройти в гостиную';
  }

  function stopInput() {
    down.clear();touch.clear();velocity=[0,0];drag=null;
    last=0;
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
    stopInput();stopGuide();
    if(document.pointerLockElement===canvas) document.exitPointerLock?.();
    if(request==='exterior') roofOn=true;
    if(request==='dollhouse') roofOn=false;
    if(changed&&mode==='walk')walkAngles=[yaw,pitch];
    mode=next;
    if(changed&&mode==='walk')[yaw,pitch]=walkAngles;
    if(changed&&mode==='fly'){
      flightPosition=[w*.75,h+4,-d*.55];
      yaw=Math.atan2(w/2-flightPosition[0],d/2-flightPosition[2]);
      pitch=-.47;
      $('place').textContent='Свободный полёт';
    }
    orbit.enabled=mode==='aerial';
    orbit.target.set(w/2,h*.32,-d/2);
    if(mode==='aerial') {
      if(changed||request==='exterior'||request==='dollhouse'){
        const aspect=stage.clientWidth/Math.max(1,stage.clientHeight);
        const scale=Math.max(1,1.10/Math.max(.37,aspect));
        const offset=roofOn?[w*.57,Math.max(h+1,d*.47),d*1.18]:[w*.86,d*1.11,d*.94];
        camera.position.copy(orbit.target).add(new T.Vector3(...offset).multiplyScalar(scale));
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
    $('go').hidden=mode!=='walk'||living<0;
    $('lock').hidden=!moves()||!canvas.requestPointerLock;
    $('roof').textContent=roofOn?'Снять крышу':'Показать крышу';
    roof.visible=mode==='walk'||mode==='fly'||(mode==='aerial'&&roofOn);
    scheduleResize();
  }

  function guide() {
    if(journey) {stopGuide();return;}
    const points=nav.path(pos,living);
    if(!points||points.length<2) return;
    velocity=[0,0];
    journey={points,leg:1};
    $('go').textContent='Остановиться';
    drawSoon();
  }

  function moveGuide(dt) {
    const {points,leg}=journey;
    const [tx,ty]=points[leg];
    const dx=tx-pos[0],dy=ty-pos[1],remaining=Math.hypot(dx,dy);
    const step=speed*dt;
    const fraction=remaining<=step?1:step/remaining;
    pos=[pos[0]+dx*fraction,pos[1]+dy*fraction];
    if(remaining>.001) {
      const delta=Math.atan2(dx,dy)-yaw;
      yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*Math.min(1,dt*6);
    }
    if(fraction===1&&++journey.leg===points.length) stopGuide();
  }

  function movePlayer(dt) {
    if(journey) {moveGuide(dt);return;}
    const held=[...down.values(),...touch.values()];
    const has=key=>held.includes(key);
    const f=+has('w')-+has('s'),s=+has('d')-+has('a');
    const scale=speed*(mode==='fly'?2.6:1)*(has('boost')?1.37:1)/Math.max(1,Math.hypot(f,s));
    yaw+=(+has('e')-+has('q'))*dt*1.60;
    const vx=(Math.sin(yaw)*f+Math.cos(yaw)*s)*scale;
    const vy=(Math.cos(yaw)*f-Math.sin(yaw)*s)*scale;
    const k=reduced?1:1-Math.exp(-dt*(f||s?12:18));
    velocity[0]+=(vx-velocity[0])*k;velocity[1]+=(vy-velocity[1])*k;
    if(!f&&!s&&Math.hypot(...velocity)<.008) velocity=[0,0];
    if(mode==='fly'){
      const cap=T.MathUtils.clamp;
      flightPosition=[
        cap(flightPosition[0]+velocity[0]*dt,-w,w*2),
        cap(flightPosition[1]+(+has('up')-+has('down'))*dt*3,eye,h+18),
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
    renderer.render(scene,mode==='plan'?ortho:camera);
    frames++;
    if(!ready) {
      ready=true;
      firstFrameMs??=Math.round(performance.now()-clockStart);
      document.body.dataset.ready='true';
      loading.hidden=true;
      report('ready');
    }
    if(moves()&&(journey||down.size||touch.size||velocity.some(Boolean))) drawSoon();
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
    button.style.left=(r.x/w*100)+'%';
    button.style.top=(100-(r.y+r.d)/d*100)+'%';
    button.style.width=(r.w/w*100)+'%';
    button.style.height=(r.d/d*100)+'%';
    button.style.background=r.color;
    button.textContent={'Распределительный холл':'Холл','Семейный санузел':'Ванная','Гостевой санузел':'Санузел'}[r.n]||r.n;
    button.setAttribute('aria-label',r.n);
    button.disabled=!poses[i];
    button.onclick=()=>{
      setMode('walk');alignRoom(i);reportNavigation('walk');
      if(parentOrigin) $('rooms-picker').open=false;
      canvas.focus({preventScroll:true});
    };
    map.append(button);
  });

  const area=plan.area??plan.rooms.reduce((sum,r)=>sum+r.w*r.d,0);
  const title=`${new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(area)} м²`;
  $('house-title').textContent=`Лаборатория · дом ${title}`;
  $('house-size').textContent=`${title} · один этаж`;
  $('house-summary').textContent=`Спальни: ${plan.rooms.filter(r=>r.t==='bed').length}. Санузлы: ${plan.rooms.filter(r=>r.t==='bath').length}.`;
  document.title=`IRGE · Живой 3D, дом ${title}`;

  orbit.addEventListener('change',drawSoon);
  new ResizeObserver(scheduleResize).observe(stage);
  window.addEventListener('blur',()=>{stopInput();stopGuide();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stopInput();stopGuide();}
    else drawSoon();
  });
  canvas.addEventListener('blur',()=>{down.clear();velocity=[0,0];});
  canvas.addEventListener('pointerdown',event=>{
    if(!moves()||locked||drag||event.button!==0) return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    stopGuide();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId||!moves()) return;
    turn(drag.x-event.clientX,drag.y-event.clientY);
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
  document.querySelectorAll('[data-walk]').forEach(button=>{
    button.addEventListener('pointerdown',event=>{
      if(!moves()) return;
      event.preventDefault();button.setPointerCapture(event.pointerId);
      touch.set(event.pointerId,button.dataset.walk);stopGuide();drawSoon();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(type,event=>touch.delete(event.pointerId));
    button.addEventListener('click',event=>{
      if(event.detail!==0||!moves()) return;
      touch.set(-1,button.dataset.walk);movePlayer(.19);touch.delete(-1);drawSoon();
    });
  });
  document.querySelectorAll('[data-mode-button]').forEach(button=>button.onclick=()=>setMode(button.dataset.modeButton));
  $('roof').onclick=()=>{roofOn=!roofOn;setMode('aerial');};
  $('reset').onclick=()=>{setMode('walk');alignRoom(-1);reportNavigation('walk');canvas.focus({preventScroll:true});};
  $('go').onclick=()=>{guide();canvas.focus({preventScroll:true});};
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();lost=true;ready=false;
    cancelAnimationFrame(raf);raf=0;stopInput();stopGuide();
    delete document.body.dataset.ready;
    loading.textContent='Восстанавливаем 3D-сцену…';loading.hidden=false;
    restoreTimer=setTimeout(()=>{loading.textContent=failedMessage;report('failed');},5000);
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    clearTimeout(restoreTimer);lost=false;loading.textContent=waitMessage;drawSoon();
  });
  window.__irgeView=()=>({mode,position:[...pos],yaw,pitch,room:nav.roomAt(pos),roofVisible:roof.visible,
    ready,source:spec.hash,frames,firstFrameMs,camera:camera.position.toArray(),colliderCount:colliders?.length??0});
  setMode(requestedMode??'walk');
  if(!parentOrigin) canvas.focus({preventScroll:true});
  return {setMode(mode){setMode(mode);if(moves()) canvas.focus({preventScroll:true});}};
}

async function start() {
  const bundle=await input();
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));
  const scene=new T.Scene();scene.background=new T.Color('#a5b4ba');
  const media=await sceneAssets(renderer,scene,bundle);
  controls=createViewer(renderer,scene,bundle.house,media);
}

start().catch(error=>{
  loading.textContent=failedMessage;
  console.warn('IRGE 3D:',error.message);
  report('failed');
});
