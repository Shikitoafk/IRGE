'use strict';
const $=x=>document.getElementById(x), canvas=$('view'), ctx=canvas.getContext('2d');
let options=[],selected=0,mode='3d',roof=false,yaw=-2.38,elevation=.67,zoom=1,active=null;
const fmt=(v)=>new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(v);
function brief(){return {area:Number($('area').value),bed:Number($('bed').value),bath:Number($('bath').value),utility:$('utility').checked};}
function choose(v){selected=v;document.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.v===v)));render();}
function regenerate(preferred=0){
 try{const p=[0,1,2].map(i=>generate(brief(),i));if(p.some(x=>audit(x).length))throw Error('Не удалось собрать непротиворечивый план.');options=p;renderAlternatives();$('error').textContent='';choose([0,1,2].includes(preferred)?preferred:0);}
 catch(e){$('error').textContent=e.message;}
}
const fn=(x)=>x.toFixed(2);
function renderAlternatives(){
 const M=7,w=104,h=62,scale=Math.min((w-2*M)/Math.max(...options.map(p=>p.width)),(h-2*M)/Math.max(...options.map(p=>p.depth)));
 const livingAreas=options.map(p=>p.rooms.find(r=>r.t==='living').area);
 for(const b of document.querySelectorAll('[data-v]')){
  const i=Number(b.dataset.v),p=options[i],l=livingAreas[i],beds=p.rooms.filter(r=>r.t==='bed');
  const sx=(w-p.width*scale)/2,sy=(h-p.depth*scale)/2;
  const marks=p.rooms.map(r=>'<rect x="'+fn(sx+r.x*scale)+'" y="'+fn(sy+r.y*scale)+'" width="'+fn(r.w*scale)+'" height="'+fn(r.d*scale)+'" fill="'+r.color+'" stroke="#6c6357" stroke-width=".65"/>').join('');
  b.querySelector('.mini-plan').innerHTML='<svg viewBox="0 0 '+w+' '+h+'" aria-hidden="true" focusable="false">'+marks+'</svg>';
  b.querySelector('.variant-measures').textContent=fmt(p.width)+' × '+fmt(p.depth)+'\u00a0м';
  const together=beds.length>1&&beds.every(r=>r.x===beds[0].x);
  const largest=l===Math.max(...livingAreas)&&Math.max(...livingAreas)-Math.min(...livingAreas)>=1;
  b.querySelector('.variant-benefit').textContent=largest?'Гостиная '+fmt(l)+'\u00a0м²':together?'Спальни рядом':'Гостиная '+fmt(l)+'\u00a0м²';
 }
}
function planFurniture(r,x,y,w,d){
 const icon={
  living:'<rect x="6" y="2" width="27" height="13" rx="3"/><path d="M10 7h19v6M11 3v4m17-4v4"/><rect x="15" y="20" width="12" height="6" rx="2"/><path d="M7 31h25m-21-2h17"/>',
  bed:'<rect x="11" y="3" width="20" height="27" rx="2"/><rect x="13" y="6" width="7" height="7" rx="1"/><rect x="22" y="6" width="7" height="7" rx="1"/><path d="M11 16h20M34 3h5v6h-5zM3 3h5v6H3z"/>',
  kitchen:'<path d="M3 4h33v7H10v17H3z"/><circle cx="18" cy="7.5" r="1.5"/><circle cx="23" cy="7.5" r="1.5"/><rect x="4.5" y="15" width="4" height="6" rx="1"/><rect x="19" y="17" width="16" height="10" rx="2"/><path d="M22 15v-2h9v2m-9 14v2h9v-2"/>',
  bath:'<rect x="4" y="3" width="14" height="24" rx="4"/><rect x="7" y="7" width="8" height="16" rx="3"/><rect x="25" y="3" width="8" height="5" rx="1"/><ellipse cx="29" cy="12" rx="4" ry="5"/><rect x="24" y="21" width="11" height="7" rx="2"/>',
  utility:'<rect x="6" y="5" width="13" height="19" rx="2"/><circle cx="12.5" cy="15" r="4"/><rect x="24" y="5" width="11" height="12" rx="1"/><path d="M25 20h10m-10 4h10"/>'
 }[r.t];
 if(!icon||w<90||d<65)return '';
 const k=Math.min(w/64,d/82,1.65);
 return '<g aria-hidden="true" transform="translate('+fn(x+w/2-21*k)+' '+fn(y+d*.12)+') scale('+fn(k)+')" fill="none" stroke="#2f2c24" stroke-width="1" opacity=".34">'+icon+'</g>';
}
function svg(p,hero=false){
 const M=hero?44:55,S=Math.min(46,650/Math.max(p.width,p.depth)),w=p.width*S,d=p.depth*S;
 const X=x=>fn(M+x*S),Y=y=>fn(M+y*S);
 let t='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+fn(w+2*M)+' '+fn(d+2*M+(hero?0:24))+'" role="img" aria-label="2D концепция дома">';
 if(!hero)t+='<rect width="100%" height="100%" fill="#f7f8f4"/>';
 t+='<g font-family="Arial, sans-serif" fill="#172e29" text-anchor="middle">';
 if(!hero)t+='<text x="'+X(p.width/2)+'" y="24" font-size="15" font-weight="700">IRGE · '+fmt(p.width)+' × '+fmt(p.depth)+' м</text>';
 for(const r of p.rooms){
  t+='<rect x="'+X(r.x)+'" y="'+Y(r.y)+'" width="'+fn(r.w*S)+'" height="'+fn(r.d*S)+'" fill="'+r.color+'" stroke="'+(hero?'#28251f':'#6c6357')+'" stroke-width="'+(hero?'3':'2')+'"/>';
  t+=planFurniture(r,+X(r.x),+Y(r.y),r.w*S,r.d*S);
  const x=X(r.x+r.w/2),y=Y(r.y+r.d*(r.w*S>=90&&r.d*S>=65?.70:.5)),tiny=r.d*S<45,label=r.t==='hall'?'Холл':r.n, size=Math.max(9,Math.min(15,r.w*S/(label.length*.57+1)));
  if(r.t==='hall'){const cy=Y(r.y+r.d/2);t+='<text x="'+x+'" y="'+cy+'" transform="rotate(-90 '+x+' '+cy+')" font-size="13" font-weight="700">Коридор · '+fmt(r.area)+' м²</text>';}
  else{t+='<text x="'+x+'" y="'+fn(Number(y)-(tiny?0:3))+'" font-size="'+size+'" font-weight="700">'+r.n+'</text>';if(!tiny)t+='<text x="'+x+'" y="'+fn(Number(y)+14)+'" font-size="11">'+fmt(r.area)+' м²'+(hero?'':' · '+fmt(r.w)+' × '+fmt(r.d)+' м')+'</text>';}
 }
 for(const op of p.openings){
  const path=op.axis==='x'?'M'+X(op.from)+' '+Y(op.fixed)+'H'+X(op.to):'M'+X(op.fixed)+' '+Y(op.from)+'V'+Y(op.to);
  t+='<path d="'+path+'" stroke="'+(hero?'#faf8f3':op.kind==='entrance'?'#f7f8f4':'#fffaf3')+'" stroke-width="5"/>';
  if(!hero&&op.kind==='entrance')t+='<text x="'+X((op.from+op.to)/2)+'" y="44" font-size="11">вход</text>';
 }
 if(hero){
  const xd=fn(M+w+19),ym=fn(M+d/2),yt=Y(0),yb=Y(p.depth);
  t+='<path d="M'+xd+' '+yt+'V'+yb+'" stroke="#6e6556" stroke-width="1.5"/>';
  for(const yy of [yt,yb])t+='<path d="M'+fn(M+w+12)+' '+yy+'h14" stroke="#6e6556" stroke-width="1.5"/>';
  t+='<g transform="translate('+xd+' '+ym+') rotate(-90)"><rect x="-28" y="-9" width="56" height="18" fill="#faf8f3"/><text y="5" font-size="15" font-weight="700">'+fmt(p.depth)+' м</text></g>';
  const inDoor=p.openings.find(o=>o.kind==='entrance');
  if(inDoor){const ix=X((inDoor.from+inDoor.to)/2),iy=Y(inDoor.fixed);t+='<path d="M'+ix+' '+fn(Number(iy)-7)+'l-5 -8h10z" fill="#9d3813"/><text x="'+ix+'" y="'+fn(Number(iy)-21)+'" font-size="13" font-weight="700">Вход</text>';}
  const xm=X(p.width/2),y=fn(M+d+17),xr=X(p.width),xl=X(0);
  t+='<path d="M'+xl+' '+y+'H'+xr+'" fill="none" stroke="#5d5549" stroke-width="1.5"/>';
  for(const xx of [xl,xr])t+='<path d="M'+xx+' '+fn(M+d+10)+'v14" stroke="#5d5549" stroke-width="1.5"/>';
  t+='<rect x="'+fn(Number(xm)-30)+'" y="'+fn(M+d+7)+'" width="60" height="20" fill="#faf8f3"/><text x="'+xm+'" y="'+fn(M+d+22)+'" font-size="16" font-weight="700">'+fmt(p.width)+' м</text>';
 }else t+='<text x="'+X(p.width/2)+'" y="'+fn(d+2*M)+'" font-size="11" fill="#52695f">Эскиз. Не для строительства.</text>';
 return t+'</g></svg>';
}
let revealTimer=0,revealFrame=0;
function stopReveal(){
 clearTimeout(revealTimer);cancelAnimationFrame(revealFrame);revealTimer=revealFrame=0;
 $('plan').classList.remove('assemble');canvas.classList.remove('lift');
}
function selectMode(next){stopReveal();mode=next;render();}
function revealPlan(){
 stopReveal();
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){selectMode('3d');return;}
 mode='2d';render();$('plan').classList.add('assemble');
 revealTimer=setTimeout(()=>{
  if($('drawing').hidden||$('workspace').hidden)return stopReveal();
  yaw=0;elevation=1.50;zoom=1;mode='3d';render();canvas.classList.add('lift');
  const start=performance.now();
  function tick(now){
   const t=Math.min(1,(now-start)/620),q=1-Math.pow(1-t,3);
   yaw=.76*q;elevation=1.50-(1.50-.67)*q;
   if(options.length)draw(options[selected]);
   if(t<1)revealFrame=requestAnimationFrame(tick);else stopReveal();
  }
  revealFrame=requestAnimationFrame(tick);
 },480);
}
const normals=[[0,0,-1],[0,0,1],[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]];
function shade(hex,k){return '#'+[1,3,5].map(i=>Math.min(255,Math.round(parseInt(hex.slice(i,i+2),16)*k)).toString(16).padStart(2,'0')).join('');}
function draw(p,canvasOverride=canvas, scene=null){
 const canvas=canvasOverride,ctx=canvas.getContext("2d");
 if(!ctx || !canvas.clientWidth || !canvas.clientHeight)return;
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const a=scene?.angle??yaw,el=scene?.tilt??elevation;
 const c=Math.cos(a),s=Math.sin(a),ce=Math.cos(el),se=Math.sin(el);
 const sc=Math.min(w/(Math.hypot(p.width,p.depth)*1.13),h/(Math.hypot(p.width,p.depth)*.76+p.height))*(scene?.scale??zoom);
 const u=(x,y,z)=>{x-=p.width/2;y-=p.depth/2;const dep=x*s+y*c;return [(scene?scene.x*w:w/2)+(x*c-y*s)*sc,(scene?scene.y*h:h*.535)+(dep*se-z*ce)*sc,dep*ce+z*se];};
 if(!scene){ctx.lineWidth=.7;ctx.strokeStyle='#d3b98432';
 const mx=Math.ceil(p.width+2),my=Math.ceil(p.depth+2);
 ctx.beginPath();for(let i=-2;i<=mx;i++){const a=u(i,-2,-.26),b=u(i,my,-.26);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}
 for(let j=-2;j<=my;j++){const a=u(-2,j,-.26),b=u(mx,j,-.26);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}ctx.stroke();}
 if(scene){ctx.save();ctx.translate(scene.x*w,scene.y*h);ctx.scale(1,.26);ctx.filter='blur(10px)';ctx.beginPath();ctx.ellipse(0,0,p.width*sc*.52,p.depth*sc*.42,0,0,2*Math.PI);ctx.fillStyle='#211d1670';ctx.fill();ctx.restore();}
 const polys=[];for(const b of mesh(p,scene?true:roof)){const ps=vertices(b).map(v=>u(...v));
 for(let i=0;i<faces.length;i++){if(b.name==="foundation"&&i===1)continue;const [nx,ny,nz]=normals[i];if(nx*s*ce+ny*c*ce+nz*se<.00001)continue;
  const v=faces[i].map(j=>ps[j]);polys.push({v,z:v.reduce((z,a)=>z+a[2],0)/4,color:shade(b.color,[.68,1,.78,.87,.82,.88][i])});}}
 polys.sort((a,b)=>a.z-b.z);ctx.lineWidth=.62;ctx.strokeStyle='#211d1680';
 for(const o of polys){ctx.beginPath();ctx.moveTo(o.v[0][0],o.v[0][1]);for(const [x,y] of o.v.slice(1))ctx.lineTo(x,y);ctx.closePath();ctx.fillStyle=o.color;ctx.fill();ctx.stroke();}
}
function render(){
 const p=options[selected];if(!p)return;
 $('summary').innerHTML='<span>Площадь: <b>'+fmt(p.area)+' м²</b></span><span>Габариты: <b>'+fmt(p.width)+' × '+fmt(p.depth)+' м</b></span><span>Помещения: <b>'+p.rooms.length+'</b></span>';
 const small=p.rooms.filter(r=>r.t!=='hall'&&(r.d<1.35||r.w<1.35));if(small.length)$('summary').insertAdjacentHTML('beforeend','<span class="warn">Проверьте пропорции узких помещений в 2D.</span>');
 $('plan').hidden=mode!=='2d';canvas.hidden=mode!=='3d';
 $('to2d').setAttribute('aria-pressed',String(mode==='2d'));$('to3d').setAttribute('aria-pressed',String(mode==='3d'));
 $('roof').disabled=mode==='2d';$('reset').disabled=mode==='2d';
 $('sceneLabel').textContent=(mode==='3d'?'Объём':'План')+' · вариант '+(selected+1);canvas.parentElement.dataset.mode=mode;
 $('legend').textContent=mode==='3d'?'Потяните для вращения · Колесо для масштаба':'Белые разрывы отмечают проёмы';
 if(mode==='3d')draw(p);else $('plan').innerHTML=svg(p);
}
function download(s,name,type){const u=URL.createObjectURL(new Blob([s],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
$('brief').addEventListener('submit',e=>{e.preventDefault();regenerate();});
for(const b of document.querySelectorAll('[data-v]'))b.onclick=()=>{stopReveal();choose(+b.dataset.v);document.dispatchEvent(new Event('irge:variant-selected'));};
$('to2d').onclick=()=>selectMode('2d');$('to3d').onclick=()=>selectMode('3d');
$('roof').onclick=()=>{stopReveal();roof=!roof;$('roof').setAttribute('aria-pressed',String(roof));$('roof').textContent=roof?'Скрыть крышу':'Показать крышу';render();};
$('reset').onclick=()=>{stopReveal();yaw=-2.38;elevation=.67;zoom=1;render();};
$('svg').onclick=()=>download(svg(options[selected]),'irge-'+(selected+1)+'.svg','image/svg+xml');
$('obj').onclick=()=>download(obj(options[selected],roof),'irge-'+(selected+1)+'.obj','text/plain');
const lim=(x,a,b)=>Math.min(b,Math.max(a,x));
canvas.onpointerdown=e=>{stopReveal();active={x:e.clientX,y:e.clientY,id:e.pointerId};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!active||e.pointerId!==active.id)return;yaw+=(e.clientX-active.x)*.009;elevation=lim(elevation+(e.clientY-active.y)*.008,.22,1.38);active={x:e.clientX,y:e.clientY,id:e.pointerId};draw(options[selected]);};
canvas.onpointerup=canvas.onpointercancel=()=>active=null;
canvas.addEventListener('wheel',e=>{e.preventDefault();stopReveal();zoom=lim(zoom*Math.exp(-e.deltaY*.001),.55,2.4);draw(options[selected]);},{passive:false});
canvas.onkeydown=e=>{const d=.08;switch(e.key){case 'ArrowLeft':yaw-=d;break;case 'ArrowRight':yaw+=d;break;case 'ArrowUp':elevation=lim(elevation+d,.22,1.38);break;case 'ArrowDown':elevation=lim(elevation-d,.22,1.38);break;case '+':case '=':zoom=lim(zoom*1.12,.55,2.4);break;case '-':zoom=lim(zoom/1.12,.55,2.4);break;default:return;}e.preventDefault();stopReveal();draw(options[selected]);};
if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(mode==='3d'&&options.length)draw(options[selected]);}).observe(canvas);
regenerate();
