'use strict';
(()=>{
const cv=$('tourView'),dlg=$('tourDialog'),rooms=$('tourRooms'),badge=$('tourBadge'),help=$('tourHelp'),pcv=$('panoramaView');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let p,mode='orbit',withRoof=true,paused=false,angle=-.86,pos=[0,0],yaw=.2,pitch=0,route=null,frame=0,last=0,grab=null,blocks=[],geometry=[],painter,activeRoom=-1;
const keys=new Set(), touch=new Map(), PI=Math.PI, clamp=lim;
let fly=[0,0,2],velocity=[0,0,0],wasLocked=false,unlockedAt=-Infinity;
let pointGraph=null,point=-1,pointEpoch=0,pointDirty=false,panorama=null,panoramaAsset=null;
let panoramicDemo=false,pitchMode=false,panoramaPending=false,streetMotion=null,streetEpoch=0;
const doorLayer=$('tourDoorTargets'),sourceLabel=$('tourSceneSource'),imageMemo=new Map(),depthMemo=new Map();
let panoIds=new Set();
const pitchRooms=new Set(['outside','room-1','room-3']);
const pointAllowed=i=>!panoramicDemo||panoIds.has(pointGraph.nodes[i]?.id)&&(!pitchMode||pitchRooms.has(pointGraph.nodes[i]?.id));
const pointNeighbors=()=>pointGraph?.nodes[point]?.neighbors.filter(d=>pointAllowed(d.i))||[];
const canUsePoint=i=>IRGEPanoramaPlan.canJump(pointGraph,point,i)&&pointAllowed(i);
function loadPano(src){
 if(!imageMemo.has(src))imageMemo.set(src,new Promise((resolve,reject)=>{
  const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Panorama not available'));img.src=src;
 }).catch(e=>{imageMemo.delete(src);throw e;}));
 return imageMemo.get(src);
}
function loadDepth(asset){
 const src=asset.depth;
 if(typeof src!=='string'||(!/^panoramas\/irge-118-(room-[1-9]|outside)\.bin$/.test(src)&&!/^data:application\/octet-stream;base64,[a-z0-9+/]+=*$/i.test(src)))return Promise.reject(Error('No depth'));
 if(!depthMemo.has(src))depthMemo.set(src,fetch(src).then(r=>{if(!r.ok)throw Error('Depth unavailable');return r.arrayBuffer();}).catch(e=>{depthMemo.delete(src);throw e;}));
 return depthMemo.get(src);
}
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function drawDoorTargets(eye,front,right,up,aspect){
 if(doorLayer.hidden)return;
 const f=Math.min(1.6,1.8*aspect);
 for(const b of doorLayer.children){
  const [x,y]=b.doorXY,d=[x-eye[0],y-eye[1],1.17-eye[2]],z=dot3(d,front);
  const u=dot3(d,right)*f/(z*aspect),v=dot3(d,up)*f/z;
  b.hidden=z<=.06||Math.abs(u)>.79||Math.abs(v)>.77;
  if(!b.hidden){b.style.left=(50+50*u)+'%';b.style.top=(50-50*v)+'%';}
 }
}
function forwardDoor(angle){
 const eye=pointGraph?.nodes[point]?.eye;
 if(!eye)return;
 const list=pointNeighbors().map(x=>({i:x.i,score:Math.cos(Math.atan2(x.xy[0]-eye[0],x.xy[1]-eye[1])-angle)})).sort((x,y)=>y.score-x.score);
 if(list[0]?.score>.53)jumpPoint(list[0].i);
}

const isLocked=()=>document.pointerLockElement===cv;
const pressed=k=>keys.has(k)||Array.from(touch.values()).includes(k);
const dirs=[[0,0,-1],[0,0,1],[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]], colors={bed:'#dbc9ae',living:'#cdb694',bath:'#a8aaa1',hall:'#d9c4a4',utility:'#bfb8ab',kitchen:'#c5ab88'};
function world(){
 const base=mesh(p,mode==='hotspots'||mode!=='walk'&&withRoof).filter(b=>mode!=='walk'||!b.name.includes('window-glass')).map(b=>{
  let color=b.color;
  if(b.name.startsWith('floor-'))color=colors[b.name.slice(6)]||color;
  if(b.name==='flat-concept-roof')color='#605747';
  if(b.name==='window-glass')color='#859c98';
  return {...b,color};
 });
 const box=(name,x,y,z,w,d,h,color)=>base.push({name,x,y,z,w,d,h,color});
 box('terrain',-130,-130,-.48,260,260,.19,'#a2997c');
 box('base-ground',-2.5,-2.5,-.34,p.width+5,p.depth+5,.063,'#c0b393');
 box('front-path',p.width/2-.64,-2.5,-.277,1.28,2.55,.035,'#e2d4b8');
 const interior=mode!=='orbit'||!withRoof;
 if(interior)base.push(...roomFixtures(p));
 if(interior)for(const r of p.rooms){
  if(r.t==='hall'||r.w<1.35||r.d<1.35)continue;
  const left=r.x===0,depth=Math.min(r.d*.50,1.85),size=Math.min(r.w*.43,1.57),x=left?r.x+.20:r.x+r.w-size-.20,y=r.y+.19;
  if(r.t==='bed'){
   box('bed-base',x,y,0,size,depth,.30,'#99795d');
   box('bed-linen',x+.04,y+.04,.30,size-.08,depth-.08,.13,'#c3ac8a');
   box('pillow',x+.11,y+.11,.43,size-.22,.31,.09,'#f2e8d4');
  }else if(r.t==='living'){
   box('cabinet',x,y,0,Math.min(.64,size),depth,.57,'#96745a');
   box('cabinet-top',x-.03,y-.03,.57,Math.min(.70,size),depth+.06,.07,'#e1cbb0');
  }
 }
 geometry=base;painter?.load(base);
}
function rgb(hex,k){return [1,3,5].map(i=>Math.min(255,Math.round(parseInt(hex.slice(i,i+2),16)*k))/255);}
const light=[.7,1,.83,.89,.78,.94];
function makePainter(){
 const gl=cv.getContext('webgl',{antialias:true,preserveDrawingBuffer:true});
 if(!gl)return fallback();
 const sh=(type,s)=>{const x=gl.createShader(type);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x));return x;};
 const pr=gl.createProgram();
 gl.attachShader(pr,sh(gl.VERTEX_SHADER,`attribute vec3 point;attribute vec3 shade;uniform vec3 eye,right,up,front;uniform float aspect;varying vec3 c;varying float d;void main(){vec3 q=point-eye;d=dot(q,front);float f=min(1.6,1.8*aspect);gl_Position=vec4(dot(q,right)*f/aspect,dot(q,up)*f,1.001*d-.101,d);c=shade;}`));
 gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,`precision mediump float;varying vec3 c;varying float d;void main(){gl_FragColor=vec4(mix(c,vec3(.80,.76,.67),smoothstep(26.,110.,d)*.85),1.);}`));
 gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(pr));gl.useProgram(pr);
 const l={};for(const k of ['eye','right','up','front','aspect'])l[k]=gl.getUniformLocation(pr,k);
 const buf=gl.createBuffer(),pt=gl.getAttribLocation(pr,'point'),shade=gl.getAttribLocation(pr,'shade');
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.enableVertexAttribArray(pt);gl.enableVertexAttribArray(shade);gl.vertexAttribPointer(pt,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(shade,3,gl.FLOAT,false,24,12);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
 let n=0;
 return {load(list){const a=[];for(const b of list){const v=vertices(b);for(let i=0;i<6;i++){const c=rgb(b.color,light[i]);for(const j of [0,1,2,0,2,3])a.push(...v[faces[i][j]],...c);}}n=a.length/6;gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(a),gl.STATIC_DRAW);},
 draw(eye,right,up,front){gl.viewport(0,0,cv.width,cv.height);gl.clearColor(.79,.76,.68,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniform1f(l.aspect,cv.width/cv.height);for(const [k,v] of Object.entries({eye,right,up,front}))gl.uniform3fv(l[k],v);gl.drawArrays(gl.TRIANGLES,0,n);}};
}
function fallback(){
 const g=cv.getContext('2d');
 if(!g)throw Error('Нет поддержки 3D');
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),near=.06;
 function clip(a){
 const out=[];
 for(let i=0;i<a.length;i++){const u=a[i],v=a[(i+1)%a.length];if(u[2]>=near)out.push(u);if((u[2]>=near)!==(v[2]>=near)){const f=(near-u[2])/(v[2]-u[2]);out.push(u.map((x,j)=>x+(v[j]-x)*f));}}
 return out;
 }
 return {load(){},draw(eye,right,up,front){const w=cv.width,h=cv.height,S=Math.min(h*.8,w*.9);g.fillStyle='#c9c2ad';g.fillRect(0,0,w,h);
 const polygons=[];
 for(const b of geometry){const vv=vertices(b);const pr=vv.map(v=>{const q=v.map((x,i)=>x-eye[i]);return [dot(q,right),dot(q,up),dot(q,front)];});
 for(let i=0;i<6;i++){const f=faces[i],a=vv[f[0]].map((x,j)=>eye[j]-x);if(dot(a,dirs[i])<0)continue;
 const s=clip(f.map(j=>pr[j]));if(s.length<3)continue;polygons.push({s,z:b.name==='terrain'?1000:s.reduce((x,y)=>x+y[2],0)/s.length,c:rgb(b.color,light[i])});}}
 polygons.sort((a,b)=>b.z-a.z);
 for(const {s,c} of polygons){g.beginPath();s.forEach(([x,y,z],i)=>g[i?'lineTo':'moveTo'](w/2+x/z*S,h/2-y/z*S));g.closePath();g.fillStyle='rgb('+c.map(v=>Math.round(v*255)).join(',')+')';g.fill();}
 }};
}
function draw(){
 const target=mode==='hotspots'&&panoramaAsset?pcv:cv;
 if(!painter||!dlg.open||!target.clientWidth||panoramaPending&&panoramaAsset)return;
 const d=Math.min(devicePixelRatio||1,1.5),w=Math.round(target.clientWidth*d),h=Math.round(target.clientHeight*d);
 if(target.width!==w||target.height!==h){target.width=w;target.height=h;}
 let eye,a,e;
 if(mode==='orbit'){
  const dist=Math.hypot(p.width,p.depth)*Math.max(1.08,.95*h/w);
  eye=[p.width/2+Math.sin(angle)*dist,p.depth/2-Math.cos(angle)*dist,dist*(.38+.08*Math.sin(angle-.7))];
  a=Math.atan2(p.width/2-eye[0],p.depth/2-eye[1]);
  e=Math.atan2(1.25-eye[2],dist);
 }else{eye=mode==='free'?fly:mode==='hotspots'&&pointGraph?.nodes[point]?pointGraph.nodes[point].eye:[...pos,1.53];a=yaw;e=pitch;}
 const front=[Math.sin(a)*Math.cos(e),Math.cos(a)*Math.cos(e),Math.sin(e)],right=[Math.cos(a),-Math.sin(a),0],up=[-Math.sin(a)*Math.sin(e),-Math.cos(a)*Math.sin(e),Math.cos(e)];
 if(target===pcv){if(panorama.draw(front,right,up,panoramaAsset.imageYaw??panoramaAsset.yaw)){drawDoorTargets(eye,front,right,up,w/h);return;}clearPanorama();draw();return;}
 painter.draw(eye,right,up,front);
}
function clearPanorama(){panoramaAsset=null;panoramaPending=false;pcv.hidden=true;cv.hidden=pitchMode;doorLayer.hidden=true;
 sourceLabel.textContent='3D-модель';sourceLabel.dataset.source='geometry';
}
function tryPanorama(node){
 const epoch=++pointEpoch,plan=p;
 const stillCurrent=()=>epoch===pointEpoch&&p===plan&&mode==='hotspots'&&dlg.open;
 if(!IRGEPanoramaAssets.length){clearPanorama();return;}
 if(panoramicDemo){panoramaPending=true;doorLayer.hidden=true;sourceLabel.textContent='Загружаю панораму…';$('pitchRetry').hidden=true;}
 else clearPanorama();
 IRGEPanoramaPlan.hash(plan).then(async h=>{
  if(!stillCurrent())return;
  const asset=IRGEPanoramaPlan.boundAsset(IRGEPanoramaAssets,h,node);
  if(!asset){clearPanorama();pointDirty=true;return;}
  const img=await loadPano(asset.image);
  if(!stillCurrent())return;
  panorama??=IRGEPanoramaView.create(pcv);
  if(!panorama?.load(img))throw Error('No panorama renderer');
  const focused=[cv,pcv].includes(document.activeElement),wasPano=!!panoramaAsset;
  panoramaAsset=asset;panoramaPending=false;cv.hidden=true;pcv.hidden=false;
  if(focused)pcv.focus({preventScroll:true});
  sourceLabel.textContent=asset.kind==='geometry-render'?'Рендер 360°':'ИИ-визуализация · эскиз';
  sourceLabel.dataset.source=asset.kind;
  doorLayer.hidden=asset.kind!=='geometry-render';
  if(wasPano&&!reduced.matches&&!pitchMode)pcv.animate([{opacity:.72},{opacity:1}],{duration:150,easing:'ease-out'});
  draw();
  if(panoramicDemo&&!pitchMode)loadDepth(asset).catch(()=>{});
  if(panoramicDemo)for(const k of pointNeighbors()){
   const next=IRGEPanoramaPlan.boundAsset(IRGEPanoramaAssets,h,pointGraph.nodes[k.i]);
   if(next){loadPano(next.image).catch(()=>{});if(!pitchMode)loadDepth(next).catch(()=>{});}
  }
 }).catch(()=>{if(stillCurrent()){
   if(pitchMode){panoramaPending=false;doorLayer.hidden=true;sourceLabel.textContent='Панорама не загрузилась';$('pitchRetry').hidden=false;}
   else{clearPanorama();if(panoramicDemo)help.textContent='Не удалось загрузить панораму. Здесь открыта исходная 3D-модель.';pointDirty=true;}
 }});
}
function updatePoints(){
 const node=pointGraph?.nodes[point];if(!node)return;
 $('tourCurrentPoint').textContent='Сейчас: '+node.name;
 for(const b of $('tourPointMap').querySelectorAll('button')){
  const i=Number(b.dataset.hotspot);b.setAttribute('aria-current',String(i===point));
  b.setAttribute('aria-disabled',String(i===point||!canUsePoint(i)));
 }
 const next=$('tourPointNext'),focused=next.contains(document.activeElement);
 next.replaceChildren(...pointNeighbors().map(k=>{
  const target=pointGraph.nodes[k.i],button=document.createElement('button');button.type='button';
  button.textContent=pitchMode?({'outside':'Во двор','room-1':node.id==='outside'?'Зайти внутрь':'В прихожую','room-3':'В гостиную'})[target.id]||target.name:target.name;
  if(pitchMode){button.classList.toggle('pitch-main-step',target.id==='room-3'||target.id==='room-1'&&node.id==='outside');}
  button.onclick=()=>jumpPoint(k.i);return button;
 }));
 const hadDoorFocus=doorLayer.contains(document.activeElement);
 doorLayer.replaceChildren(...pointNeighbors().map(k=>{
  const target=pointGraph.nodes[k.i],b=document.createElement('button');b.type='button';b.hidden=true;
  b.className='tour-door';
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),arrow=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('width','21');svg.setAttribute('height','21');
  arrow.setAttribute('d','M5 12h12m-5-5 5 5-5 5');arrow.setAttribute('fill','none');arrow.setAttribute('stroke','currentColor');arrow.setAttribute('stroke-width','2');arrow.setAttribute('stroke-linecap','round');arrow.setAttribute('stroke-linejoin','round');svg.append(arrow);b.append(svg);
  b.title='Перейти: '+target.name;
  b.setAttribute('aria-label','Перейти: '+target.name);b.doorXY=k.xy;b.onclick=()=>jumpPoint(k.i);return b;
 }));
 if(hadDoorFocus)(pcv.hidden?cv:pcv).focus({preventScroll:true});
 if(focused){if(pitchMode)(pcv.hidden?$('pitchPlan'):pcv).focus({preventScroll:true});else $('tourPointMap').querySelector('[aria-current=true]')?.focus({preventScroll:true});}
}
function commitPoint(i,view=null){
 const node=pointGraph.nodes[i];point=i;yaw=view?.yaw??node.yaw;pitch=view?.pitch??node.pitch;
 badge.textContent=node.name.toUpperCase();tryPanorama(node);updatePoints();draw();
}
function stopStreet(){++streetEpoch;streetMotion=null;delete dlg.dataset.moving;}
function streetFrame(now){
 const st=streetMotion;if(!st||!st.pair)return false;
 const t=Math.min(1,(now-st.started)/st.path.duration),view=st.path.sample(t);
 if(t>=1){stopStreet();commitPoint(st.to,view);return true;}
 const a=view.yaw,e=view.pitch;
 view.front=[Math.sin(a)*Math.cos(e),Math.cos(a)*Math.cos(e),Math.sin(e)];
 view.right=[Math.cos(a),-Math.sin(a),0];view.up=[-Math.sin(a)*Math.sin(e),-Math.cos(a)*Math.sin(e),Math.cos(e)];
 if(panorama?.motion(st.pair,view))return true;
 stopStreet();commitPoint(st.to,view);return true;
}
function jumpPoint(i,first=false){
 if(mode!=='hotspots'||!pointGraph?.nodes[i]?.reachable||!first&&!canUsePoint(i)||streetMotion)return;
 const node=pointGraph.nodes[i];
 if(first||pitchMode||!panoramicDemo||!panoramaAsset||!panorama?.prepareMotion||reduced.matches){commitPoint(i);return;}
 const path=IRGEPanoramaMotion.route(pointGraph,point,i,yaw,pitch),a=panoramaAsset,
       b=IRGEPanoramaPlan.boundAsset(IRGEPanoramaAssets,a.planHash,node);
 if(!path||!b?.depth||!a.depth){commitPoint(i);return;}
 const epoch=++streetEpoch;
 streetMotion={to:i,path};
 const get=(o)=>Promise.all([loadPano(o.image),loadDepth(o)]).then(([img,depth])=>({id:o.hotspotId,eye:o.eye,img,depth}));
 Promise.all([get(a),get(b)]).then(([A,B])=>{
  if(epoch!==streetEpoch||!streetMotion||mode!=='hotspots'||!dlg.open)return;
  const pair=panorama.prepareMotion(A,B);
  if(!pair){stopStreet();commitPoint(i);return;}
  Object.assign(streetMotion,{pair,started:performance.now()});dlg.dataset.moving='true';doorLayer.hidden=true;
  sourceLabel.textContent='Переход через дверь';sourceLabel.dataset.source='motion';
 }).catch(()=>{if(epoch===streetEpoch){stopStreet();commitPoint(i);}});
}
function makePointMap(){
 const map=$('tourPointMap');map.replaceChildren();if(!pointGraph)return;
 const q=Math.max(p.width,p.depth)+1.55,x0=(q-p.width)/2,y0=(q-p.depth)/2;
 const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg');
 s.setAttribute('viewBox','0 0 '+q+' '+q);s.setAttribute('preserveAspectRatio','none');s.setAttribute('aria-hidden','true');
 const rect=(x,y,w,d,fill,stroke,sw)=>{const r=document.createElementNS(ns,'rect');
  for(const [k,v] of Object.entries({x,y,width:w,height:d,fill,stroke,'stroke-width':sw}))r.setAttribute(k,String(v));s.append(r);
 };
 for(const r of p.rooms)rect(x0+r.x,y0+r.y,r.w,r.d,r.color,'#766656',.045);
 for(const e of pointGraph.links){const [x,y]=e.xy;rect(x0+x-.085,y0+y-.085,.17,.17,'#39312a','none',0);}
 map.append(s);
 for(const node of pointGraph.nodes){
  if(panoramicDemo&&(!panoIds.has(node.id)||node.id==='outside'))continue;
  const b=document.createElement('button');b.type='button';b.dataset.hotspot=String(node.index);b.dataset.hotspotId=node.id;
  b.textContent=String(node.index+1);b.title=node.name;b.setAttribute('aria-label',node.name);
  b.style.left=(100*(x0+node.eye[0])/q)+'%';b.style.top=(100*(y0+node.eye[1])/q)+'%';
  b.onclick=()=>jumpPoint(node.index);map.append(b);
 }
}
function roomUpdate(){
 if(mode!=='walk')return;
 const i=TourRoute.roomAt(p,...pos);
 if(i!==activeRoom&&i>=0){activeRoom=i;badge.textContent=p.rooms[i].n.toUpperCase();rooms.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));}
}
function go(i){
 if(mode!=='walk')return;
 const way=TourRoute.route(p,pos,i);let length=0;
 const seg=way.slice(1).map((to,j)=>{const from=way[j],len=Math.hypot(to[0]-from[0],to[1]-from[1]);length+=len;return {from,to,len};}).filter(s=>s.len>1e-5);
 if(!seg.length)return;
 if(reduced.matches){pos=TourRoute.mid(p.rooms[i]);yaw=p.rooms[i].x===0?-PI/2:i===TourRoute.hallIndex(p)?0:PI/2;roomUpdate();draw();return;}
 route={seg,length,elapsed:0,duration:clamp(length/3,1.1,4.8)};
}
function updateRoute(dt){
 const r=route;r.elapsed+=dt;const t=clamp(r.elapsed/r.duration,0,1), eased=t*t*(3-2*t);let x=eased*r.length,j=0;
 for(;j<r.seg.length-1&&x>r.seg[j].len;j++)x-=r.seg[j].len;
 const s=r.seg[j],f=clamp(x/s.len,0,1),dx=s.to[0]-s.from[0],dy=s.to[1]-s.from[1];
 pos=[s.from[0]+dx*f,s.from[1]+dy*f];const target=Math.atan2(dx,dy),diff=Math.atan2(Math.sin(target-yaw),Math.cos(target-yaw));
 yaw+=diff*Math.min(dt*7,1);pitch+=(-.13-pitch)*Math.min(dt*7,1);
 if(t===1)route=null;
}
function move(dt){
 const z=(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),side=(keys.has('d')?1:0)-(keys.has('a')?1:0);
 if(keys.has('arrowleft'))yaw-=dt*1.5;if(keys.has('arrowright'))yaw+=dt*1.5;
 if(!z&&!side)return;
 const m=dt*2.14/Math.hypot(z,side),x=(Math.sin(yaw)*z+Math.cos(yaw)*side)*m,y=(Math.cos(yaw)*z-Math.sin(yaw)*side)*m;
 if(TourRoute.clear(p,blocks,pos[0]+x,pos[1]))pos[0]+=x;
 if(TourRoute.clear(p,blocks,pos[0],pos[1]+y))pos[1]+=y;
}
function resetFlight(){
 fly=[p.width+Math.max(2,p.width*.31),-Math.max(4,p.depth*.62),p.height+1.65];
 const dx=p.width*.5-fly[0],dy=p.depth*.33-fly[1];
 velocity=[0,0,0];yaw=Math.atan2(dx,dy);pitch=Math.atan2(1.35-fly[2],Math.hypot(dx,dy));keys.clear();touch.clear();draw();
}
function freeMove(dt){
 const f=+(pressed('w')||pressed('arrowup'))-+(pressed('s')||pressed('arrowdown'));
 const r=+pressed('d')-+pressed('a'),z=+pressed('space')-+pressed('shift');
 if(pressed('arrowleft'))yaw-=dt*1.6;if(pressed('arrowright'))yaw+=dt*1.6;
 const speed=4.1/Math.max(1,Math.hypot(f,r,z));
 const desired=[(Math.sin(yaw)*Math.cos(pitch)*f+Math.cos(yaw)*r)*speed,(Math.cos(yaw)*Math.cos(pitch)*f-Math.sin(yaw)*r)*speed,(z+Math.sin(pitch)*f)*speed];
 const smoothing=reduced.matches?1:1-Math.exp(-dt*15);
 velocity=velocity.map((v,i)=>v+(desired[i]-v)*smoothing);
 const reach=Math.max(p.width,p.depth)*1.8;
 fly=fly.map((x,i)=>clamp(x+velocity[i]*dt,i===2?.23:-reach,i===2?reach:(i===0?p.width:p.depth)+reach));
}
function lockState(){
 const locked=isLocked();
 if(wasLocked&&!locked){unlockedAt=performance.now();keys.clear();velocity=[0,0,0];}
 wasLocked=locked;
 $('tourLock').textContent=locked?'Мышь захвачена':'Захватить мышь';
 if(mode==='free')help.textContent=locked?'Оглядывайтесь мышью. Esc отпускает курсор.':'Перетащите вид или захватите мышь. На телефоне используйте кнопки на экране.';
}
document.addEventListener('pointerlockchange',lockState);
document.addEventListener('pointerlockerror',()=>{if(mode==='free'&&dlg.open)help.textContent='Захват мыши недоступен. Перетаскивайте вид, чтобы оглядываться.';});
document.addEventListener('mousemove',e=>{if(isLocked()&&mode==='free'){yaw+=e.movementX*.0023;pitch=clamp(pitch-e.movementY*.0023,-1.48,1.48);}});
dlg.addEventListener('cancel',e=>{if(isLocked()||performance.now()-unlockedAt<220){e.preventDefault();if(isLocked())document.exitPointerLock?.();}});
function tick(now){
 if(!dlg.open)return;
 const elapsed=Math.max(0,(now-(last||now))/1000),dt=Math.min(.08,elapsed);last=now;
 if(mode==='orbit'){if(!paused&&!grab)angle+=Math.min(elapsed,.25)*(Math.PI/13);}
 else if(mode==='free')freeMove(dt);
 else if(mode==='hotspots'){
  if(streetMotion){streetFrame(now);frame=requestAnimationFrame(tick);return;}
  const h=+keys.has('arrowright')-+keys.has('arrowleft'),v=+keys.has('arrowup')-+keys.has('arrowdown');
  if(h||v){yaw+=dt*1.4*h;pitch=clamp(pitch+dt*1.3*v,-1.42,1.42);pointDirty=true;}
  if(pointDirty){pointDirty=false;draw();}frame=requestAnimationFrame(tick);return;
 }
 else{if(route)updateRoute(elapsed);else move(dt);roomUpdate();}
 draw();frame=requestAnimationFrame(tick);
}
function setMode(next){
 stopStreet();
 if(isLocked()&&next!=='free')document.exitPointerLock?.();
 ++pointEpoch;clearPanorama();
 mode=next;route=null;keys.clear();touch.clear();grab=null;dlg.dataset.camera=mode;
 $('tourOrbit').setAttribute('aria-pressed',String(mode==='orbit'));$('tourWalk').setAttribute('aria-pressed',String(mode==='walk'));
 $('tourFree').setAttribute('aria-pressed',String(mode==='free'));
 $('tourHotspots').setAttribute('aria-pressed',String(mode==='hotspots'));
 $('tourPoints').hidden=mode!=='hotspots';$('tourSceneSource').hidden=mode!=='hotspots';
 $('tourRoof').hidden=mode==='walk'||mode==='hotspots';$('tourPause').hidden=mode!=='orbit';rooms.hidden=mode!=='walk';
 $('tourResetCamera').hidden=mode!=='free';$('tourLock').hidden=mode!=='free';$('tourKeys').hidden=mode!=='free';$('flightPad').hidden=mode!=='free';
 if(mode==='hotspots'){
  if(!pointGraph){setMode('orbit');return;}
  help.textContent=pitchMode?'Потяните вид, чтобы осмотреться.':panoramicDemo?'Потяните, чтобы осмотреться. Стрелка на двери — перейти. W — шаг к двери впереди.':'Нажмите на точку в соседней комнате.';
  $('tourPointHint').textContent=panoramicDemo?'Снаружи и четыре точки внутри. Остальные комнаты доступны в режиме «3D-прогулка».':'Перетаскивайте вид, чтобы осмотреться. На плане отмечены соседние комнаты.';
  makePointMap();
  const outside=panoramicDemo&&(pitchMode||new URLSearchParams(location.search).get('entry')!=='inside')?pointGraph.nodes.find(n=>n.id==='outside')?.index:null;
  jumpPoint(outside??pointGraph.start,true);
 }else if(mode==='walk'){
  const h=p.rooms[TourRoute.hallIndex(p)];
  pos=[h.x+h.w/2,Math.min(.70,h.d/2) ];pitch=-.13;yaw=0;activeRoom=-1;roomUpdate();
  help.textContent='Выберите комнату или идите сами на WASD. Камера проходит через двери, не сквозь стены.';
 }else if(mode==='free'){badge.textContent='СВОБОДНЫЙ ПОЛЁТ';resetFlight();lockState();}else{badge.textContent='СНАРУЖИ';help.textContent='Плавный облёт дома. Перетащите вид, чтобы повернуть камеру.';}
 world();draw();pointDirty=true;
}
function pause(v){paused=v;$('tourPause').textContent=v?'Запустить облёт':'Пауза';}
 $('tourOpen').onclick=()=>{
  p=options[selected];if(!p)return;
  pitchMode=matchRows[selected]?.source==='film'&&(document.body.dataset.pitchStart==='true'||new URLSearchParams(location.search).get('pitch')==='1');
  dlg.dataset.pitch=String(pitchMode);
  $('tourTitle').textContent=pitchMode?'Дом 118 м²':'Ваш дом в 3D';
  $('tourKicker').textContent=pitchMode?'IRGE / ДЕМОНСТРАЦИЯ':'IRGE / 3D-СТУДИЯ';
  $('pitchPlan').hidden=!pitchMode;$('pitchRetry').hidden=true;
  dlg.showModal();
  try{painter??=makePainter();}catch{help.textContent='Браузер не смог открыть 3D-тур. План и обычная 3D-модель остаются доступны.';return;}
  const candidates=IRGEPanoramaAssets.filter(x=>x.kind==='geometry-render'&&x.planHash===IRGECinema.hash);
  panoIds=new Set(candidates.map(x=>x.hotspotId));
  panoramicDemo=matchRows[selected]?.source==='film'&&panoIds.size>0;
  dlg.dataset.photo=String(panoramicDemo);
  $('tourHotspots').textContent=panoramicDemo?'Панорамы 360°':'Точки обзора';
  $('tourWalk').textContent=panoramicDemo?'3D-прогулка':'Прогулка';
  blocks=mesh(p,false).filter(TourRoute.blocking);
  pointGraph=IRGEPanoramaPlan.build(p,panoramicDemo?Object.fromEntries(candidates.map(x=>[x.hotspotId,x])):{});$('tourHotspots').disabled=!pointGraph;
  rooms.replaceChildren(...p.rooms.map((r,i)=>{const b=document.createElement('button');b.type='button';b.textContent=r.n;b.onclick=()=>go(i);return b;}));
  angle=-.86;withRoof=true;$('tourRoof').textContent='Скрыть крышу';$('tourRoof').setAttribute('aria-pressed','true');pause(reduced.matches);
  const technical=!pitchMode&&$('tourOpen').dataset.technicalWalk;
  dlg.dataset.technical=String(Boolean(technical));
  if(technical)$('tourTitle').textContent='Техническая 3D-модель';
  setMode(technical==='free'?'free':technical?'walk':pointGraph?'hotspots':'orbit');cancelAnimationFrame(frame);last=0;frame=requestAnimationFrame(tick);
 };
 $('tourClose').onclick=()=>dlg.close();
 $('pitchRetry').onclick=()=>{if(pitchMode&&pointGraph?.nodes[point])tryPanorama(pointGraph.nodes[point]);};
 $('pitchPlan').onclick=()=>{if(!pitchMode)return;dlg.close();selectMode('2d');$('drawing').scrollIntoView({block:'start'});$('to2d').focus({preventScroll:true});};
 dlg.addEventListener('close',()=>{stopStreet();cancelAnimationFrame(frame);++pointEpoch;clearPanorama();last=0;keys.clear();touch.clear();route=grab=null;if(isLocked())document.exitPointerLock?.();});
 $('tourHotspots').onclick=()=>{if(painter&&pointGraph){setMode('hotspots');cv.focus({preventScroll:true});}};
 $('tourOrbit').onclick=()=>{if(painter)setMode('orbit');};
 $('tourWalk').onclick=()=>{if(painter){setMode('walk');cv.focus({preventScroll:true});}};
 $('tourPause').onclick=()=>pause(!paused);
 $('tourRoof').onclick=()=>{withRoof=!withRoof;$('tourRoof').setAttribute('aria-pressed',String(withRoof));$('tourRoof').textContent=withRoof?'Скрыть крышу':'Показать крышу';world();draw();};
 for(const canvas of [cv,pcv]){
  canvas.onpointerdown=e=>{if(!painter||streetMotion)return;canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);grab={id:e.pointerId,x:e.clientX,y:e.clientY};route=null;};
  canvas.onpointermove=e=>{if(!grab||grab.id!==e.pointerId)return;const dx=e.clientX-grab.x,dy=e.clientY-grab.y;grab={id:e.pointerId,x:e.clientX,y:e.clientY};if(mode==='orbit')angle+=dx*.008;else{yaw+=dx*.007;const max=mode==='hotspots'?1.42:.88;pitch=clamp(pitch-dy*.006,-max,max);}draw();};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{grab=null;};
 }
 $('tourFree').onclick=()=>{if(painter){setMode('free');cv.focus({preventScroll:true});}};
 $('tourResetCamera').onclick=()=>{resetFlight();cv.focus({preventScroll:true});};
 $('tourLock').onclick=()=>{
  if(mode!=='free'||isLocked())return;cv.focus({preventScroll:true});
  try{if(!cv.requestPointerLock)throw Error();Promise.resolve(cv.requestPointerLock()).catch(()=>{help.textContent='Захват мыши недоступен. Перетаскивайте вид, чтобы оглядываться.';});}
  catch{help.textContent='Захват мыши недоступен. Перетаскивайте вид, чтобы оглядываться.';}
 };
 for(const b of document.querySelectorAll('[data-flight]')){
  b.onpointerdown=e=>{if(mode!=='free')return;e.preventDefault();b.setPointerCapture(e.pointerId);touch.set(e.pointerId,b.dataset.flight);};
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>touch.delete(e.pointerId);
  b.onclick=e=>{if(e.detail!==0||mode!=='free')return;touch.set(-1,b.dataset.flight);freeMove(.11);touch.delete(-1);velocity=[0,0,0];draw();};
 }
 const physical={KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',Space:'space',ShiftLeft:'shift',ShiftRight:'shift',ArrowUp:'arrowup',ArrowDown:'arrowdown',ArrowLeft:'arrowleft',ArrowRight:'arrowright'};
 const getKey=e=>physical[e.code]||({ ' ':'space' })[e.key]||e.key.toLowerCase();
 for(const canvas of [cv,pcv]){
  canvas.onkeydown=e=>{if(streetMotion)return;const k=getKey(e);
   if(mode==='hotspots'&&panoramicDemo&&(k==='w'||k==='s')){e.preventDefault();if(!e.repeat&&!panoramaPending)forwardDoor(yaw+(k==='s'?Math.PI:0));return;}
   if(!Object.values(physical).includes(k)||((k==='space'||k==='shift')&&mode!=='free')||(mode==='hotspots'&&!k.startsWith('arrow')))return;e.preventDefault();if(mode!=='orbit'){route=null;keys.add(k);}else if(k==='arrowleft'||k==='arrowright'){angle+=k==='arrowleft'?-.10:.10;draw();}};
  canvas.onkeyup=e=>keys.delete(getKey(e));
  canvas.onblur=()=>{keys.clear();velocity=[0,0,0];};
 }
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{pointDirty=true;}).observe(cv.parentElement);
 window.addEventListener('blur',()=>{keys.clear();touch.clear();velocity=[0,0,0];});
})();
