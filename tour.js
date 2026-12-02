'use strict';
(()=>{
const cv=$('tourView'),dlg=$('tourDialog'),rooms=$('tourRooms'),badge=$('tourBadge'),help=$('tourHelp');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let p,mode='orbit',withRoof=true,paused=false,angle=-.86,pos=[0,0],yaw=.2,pitch=0,route=null,frame=0,last=0,grab=null,blocks=[],geometry=[],painter,activeRoom=-1;
const keys=new Set(), PI=Math.PI, clamp=lim;
const dirs=[[0,0,-1],[0,0,1],[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]], colors={bed:'#dbc9ae',living:'#cdb694',bath:'#a8aaa1',hall:'#d9c4a4',utility:'#bfb8ab',kitchen:'#c5ab88'};
function world(){
 const base=mesh(p,mode==='orbit'&&withRoof).filter(b=>mode==='orbit'||!b.name.includes('window-glass')).map(b=>{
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
 const interior=mode==='walk'||!withRoof;
 if(interior)for(const r of p.rooms){
  if(r.t==='hall'||r.w<1.35||r.d<1.35)continue;
  const left=r.x===0,depth=Math.min(r.d*.50,1.85),size=Math.min(r.w*.43,1.57),x=left?r.x+.20:r.x+r.w-size-.20,y=r.y+.19;
  if(r.t==='bed'){
   box('bed-base',x,y,0,size,depth,.30,'#99795d');
   box('bed-linen',x+.04,y+.04,.30,size-.08,depth-.08,.13,'#c3ac8a');
   box('pillow',x+.11,y+.11,.43,size-.22,.31,.09,'#f2e8d4');
  }else if(r.t==='living'||r.t==='kitchen'){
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
 if(!painter||!dlg.open||!cv.clientWidth)return;
 const d=Math.min(devicePixelRatio||1,1.5),w=Math.round(cv.clientWidth*d),h=Math.round(cv.clientHeight*d);
 if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
 let eye,a,e;
 if(mode==='orbit'){
  const dist=Math.hypot(p.width,p.depth)*Math.max(1.08,.95*h/w);
  eye=[p.width/2+Math.sin(angle)*dist,p.depth/2-Math.cos(angle)*dist,dist*(.38+.08*Math.sin(angle-.7))];
  a=Math.atan2(p.width/2-eye[0],p.depth/2-eye[1]);
  e=Math.atan2(1.25-eye[2],dist);
 }else{eye=[...pos,1.53];a=yaw;e=pitch;}
 const front=[Math.sin(a)*Math.cos(e),Math.cos(a)*Math.cos(e),Math.sin(e)],right=[Math.cos(a),-Math.sin(a),0],up=[-Math.sin(a)*Math.sin(e),-Math.cos(a)*Math.sin(e),Math.cos(e)];
 painter.draw(eye,right,up,front);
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
function tick(now){
 if(!dlg.open)return;
 const elapsed=Math.max(0,(now-(last||now))/1000),dt=Math.min(.08,elapsed);last=now;
 if(mode==='orbit'){if(!paused&&!grab)angle+=Math.min(elapsed,.25)*(Math.PI/13);}
 else{if(route)updateRoute(elapsed);else move(dt);roomUpdate();}
 draw();frame=requestAnimationFrame(tick);
}
function setMode(next){
 mode=next;route=null;keys.clear();grab=null;
 $('tourOrbit').setAttribute('aria-pressed',String(mode==='orbit'));$('tourWalk').setAttribute('aria-pressed',String(mode==='walk'));
 $('tourRoof').disabled=mode==='walk';$('tourPause').hidden=mode==='walk';rooms.hidden=mode!=='walk';
 if(mode==='walk'){
  const h=p.rooms[TourRoute.hallIndex(p)];
  pos=[h.x+h.w/2,Math.min(.70,h.d/2) ];pitch=-.13;yaw=0;activeRoom=-1;roomUpdate();
  help.textContent='Нажмите название комнаты, чтобы пройти через дверь. Перетаскивание меняет обзор, W A S D и стрелки управляют движением.';
 }else{badge.textContent='СНАРУЖИ';help.textContent='Камера плавно облетает дом. Можно поставить на паузу, повернуть вручную или снять крышу.';}
 world();draw();
}
function pause(v){paused=v;$('tourPause').textContent=v?'Запустить облёт':'Пауза';}
 $('tourOpen').onclick=()=>{
  p=options[selected];if(!p)return;dlg.showModal();
  try{painter??=makePainter();}catch{help.textContent='Браузер не смог открыть 3D-тур. План и обычная 3D-модель остаются доступны.';return;}
  blocks=mesh(p,false).filter(TourRoute.blocking);
  rooms.replaceChildren(...p.rooms.map((r,i)=>{const b=document.createElement('button');b.type='button';b.textContent=r.n;b.onclick=()=>go(i);return b;}));
  angle=-.86;withRoof=true;$('tourRoof').textContent='Крыша: вкл.';$('tourRoof').setAttribute('aria-pressed','true');pause(reduced.matches);
  setMode('orbit');cancelAnimationFrame(frame);last=0;frame=requestAnimationFrame(tick);
 };
 $('tourClose').onclick=()=>dlg.close();
 dlg.addEventListener('close',()=>{cancelAnimationFrame(frame);last=0;keys.clear();route=grab=null;});
 $('tourOrbit').onclick=()=>{if(painter)setMode('orbit');};
 $('tourWalk').onclick=()=>{if(painter){setMode('walk');cv.focus({preventScroll:true});}};
 $('tourPause').onclick=()=>pause(!paused);
 $('tourRoof').onclick=()=>{withRoof=!withRoof;$('tourRoof').setAttribute('aria-pressed',String(withRoof));$('tourRoof').textContent=withRoof?'Крыша: вкл.':'Крыша: выкл.';world();draw();};
 cv.onpointerdown=e=>{if(!painter)return;cv.focus({preventScroll:true});cv.setPointerCapture(e.pointerId);grab={id:e.pointerId,x:e.clientX,y:e.clientY};route=null;};
 cv.onpointermove=e=>{if(!grab||grab.id!==e.pointerId)return;const dx=e.clientX-grab.x,dy=e.clientY-grab.y;grab={id:e.pointerId,x:e.clientX,y:e.clientY};if(mode==='orbit')angle+=dx*.008;else{yaw+=dx*.007;pitch=clamp(pitch-dy*.006,-.88,.88);}draw();};
 cv.onpointerup=cv.onpointercancel=cv.onlostpointercapture=()=>{grab=null;};
 cv.onkeydown=e=>{const k=e.key.toLowerCase();if(!['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown'].includes(k))return;e.preventDefault();if(mode==='walk'){route=null;keys.add(k);}else if(k==='arrowleft'||k==='arrowright'){angle+=k==='arrowleft'?-.10:.10;draw();}};
 cv.onkeyup=e=>keys.delete(e.key.toLowerCase());cv.onblur=()=>keys.clear();
})();
