const kinds={living:['Гостиная','#dcc3a0',24],kitchen:['Кухня','#c7c9ad',12],bed:['Спальня','#e0d5c3',14],bath:['Санузел','#c7d2cc',5],utility:['Котельная','#d2c5b7',6],hall:['Коридор','#e4dfd5',0]};
const ROOM_DEPTH={living:3.05,kitchen:2.45,bed:2.59,bath:1.48,utility:1.57},ROOM_WIDTH={living:3.25,kitchen:2.55,bed:2.75,bath:1.48,utility:1.57};
const CROSS='cross-hall';
const isCross=p=>p?.layout===CROSS;
const crossMin={entry:1.48,hall:1.34,living:3.25,kitchen:2.55,guest:1.8,family:2.44,bed:2.75,front:3.05,rear:2.90};
const edgeClose=(a,b)=>Math.abs(a-b)<1e-6;
function crossBorder(a,b){
 if(edgeClose(a.x+a.w,b.x)||edgeClose(b.x+b.w,a.x)){
  const from=Math.max(a.y,b.y),to=Math.min(a.y+a.d,b.y+b.d);
  if(to-from>1e-6)return {axis:'y',fixed:Math.max(a.x,b.x),from,to};
 }
 if(edgeClose(a.y+a.d,b.y)||edgeClose(b.y+b.d,a.y)){
  const from=Math.max(a.x,b.x),to=Math.min(a.x+a.w,b.x+b.w);
  if(to-from>1e-6)return {axis:'x',fixed:Math.max(a.y,b.y),from,to};
 }
 return null;
}
function generateCross(c,seed=0,limits={}){
 const A=c.area,N=c.bed,m=crossMin;
 if(c.utility||c.bath!==2||N<2||N>4||!Number.isInteger(N)||!(A>=45&&A<=240))throw Error('Cross layout not eligible');
 const phase=x=>((Math.imul((Number(seed)>>>0)^x,2654435761)>>>0)/4294967296);
 const minW=Math.max(N*m.bed+m.family,m.living+m.entry+m.kitchen+m.guest, limits.depth?A/limits.depth:0);
 const maxW=Math.min(limits.width??100,A/(m.front+m.hall+m.rear));
 if(minW>maxW+1e-7)throw Error('Cross layout does not fit');
 const W=Math.min(maxW,Math.max(minW,Math.sqrt(A*(1.03+.37*phase(15))))),D=A/W,hall=m.hall;
 const extraD=Math.max(0,D-m.front-hall-m.rear),front=m.front+extraD*(.43+.12*phase(91)),rear=D-front-hall;
 const entry=m.entry,guest=m.guest+Math.min(.4,Math.max(0,W-minW)*.19),free=W-entry-guest;
 const left=Math.min(free-m.kitchen,Math.max(m.living,free*(.53+.09*phase(31)))), right=left+entry;
 const R=[],O=[],add=(t,n,x,y,w,d)=>{R.push({t,n,color:kinds[t][1],x,y,w,d,area:w*d});return R.length-1;};
 const gate=(a,b,width=.88,fraction=.5)=>{
  const wall=crossBorder(R[a],R[b]),mid=wall.from+(wall.to-wall.from)*fraction;
  O.push({...wall,from:mid-width/2,to:mid+width/2,kind:'interior',height:2.06,rooms:[a,b]});
 };
 const vest=add('hall','Прихожая',left,0,entry,front), spine=add('hall','Распределительный холл',0,front,W,hall);
 O.push({kind:'entrance',axis:'x',fixed:0,from:left+(entry-.96)/2,to:left+(entry+.96)/2,height:2.12,rooms:[vest]});
 gate(vest,spine,1.04);
 const living=add('living','Гостиная',0,0,left,front), wc=add('bath','Гостевой санузел',right,0,guest,front),
  k=add('kitchen','Кухня',right+guest,0,W-right-guest,front);
 gate(living,vest,.89,.62);gate(wc,vest,.82,.48);gate(k,spine,.89);
 let x=0,remaining=W-m.family-N*m.bed;
 const famW=m.family+Math.min(.20,remaining*.09);remaining-=famW-m.family;
 const familySlot=phase(12)<.5?1:N-1, weights=Array.from({length:N},(_,i)=>.85+phase(2879+51*i)*.3),sum=weights.reduce((a,b)=>a+b,0);
 let bed=0;
 for(let i=0;i<N+1;i++){
  const family=i===familySlot,w=family?famW:m.bed+remaining*weights[bed]/sum;
  const id=add(family?'bath':'bed',family?'Семейный санузел':'Спальня '+(++bed),x,front+hall,i===N?W-x:w,rear);
  gate(id,spine,family?.85:.9);x+=w;
 }
 return {schema:'shanyraq.concept/1',source:'procedural',layout:CROSS,variant:4,area:A,width:W,depth:D,height:2.72,lW:left,xr:right,rooms:R,openings:O};
}
function crossBath(p){
 const R=p.rooms,ids=t=>R.flatMap((r,i)=>r.t===t?[i]:[]),beds=ids('bed'),baths=ids('bath');
 const ent=p.openings.find(o=>o.kind==='entrance'),h=ids('hall'),doors=new Map(p.openings.filter(o=>o.kind==='interior').map(o=>[o.rooms[0],o]));
 if(!ent||h.length!==2||baths.length!==2||!beds.length)return {ok:false};
 const [a,b]=h,guest=baths.find(i=>doors.get(i)?.rooms[1]===a),family=baths.find(i=>doors.get(i)?.rooms[1]===b);
 if(guest==null||family==null||crossBorder(R[guest],R[family])||
 beds.some(i=>doors.get(i)?.rooms[1]!==b)||ids('living').some(i=>doors.get(i)?.rooms[1]!==a))return {ok:false};
 const f=doors.get(family),g=doors.get(guest),mid=o=>(o.from+o.to)/2,nearest=Math.min(...beds.map(i=>Math.abs(mid(doors.get(i))-mid(f))))+R[b].d;
 const entryDistance=mid(g)+Math.abs(g.fixed-mid(ent));
 return {ok:nearest<=6&&entryDistance<=4,guest,family,familyBedDistance:nearest,entryDistance,score:0};
}
function crossMesh(p,roof){
 const {width:W,depth:D,height:H,rooms:R}=p, out=[],T=.145,I=.115,outer='#e1d6bb',inner='#e7e2d8';
 const box=(name,x,y,z,w,d,h,color)=>{if(Math.min(w,d,h)>1e-5)out.push({name,x,y,z,w,d,h,color});};
 const line=(name,axis,f,a,b,z,h,color,t)=>axis==='x'?box(name,a,f-t/2,z,b-a,t,h,color):box(name,f-t/2,a,z,t,b-a,h,color);
 function segment(axis,f,from,to,o,exterior){
  const t=exterior?T:I,col=exterior?outer:inner,name=exterior?'outer-wall':'inner-wall',draw=(n,a,b,z,h,c=col,v=t)=>line(n,axis,f,a,b,z,h,c,v);
  if(!o){draw(name,from,to,0,H);return;}
  draw(name,from,o.from,0,H);draw(name,o.to,to,0,H);
  if(o.kind==='window'){draw('window-sill',o.from,o.to,0,.95);draw('window-glass',o.from,o.to,.98,1.10,'#94b9bb',.025);}
  draw('lintel',o.from,o.to,o.height,H-o.height);
 }
 box('foundation',-.08,-.08,-.24,W+.16,D+.16,.23,'#a89a84');
 const entry=p.openings[0];
 R.forEach((r,i)=>{
  box('floor-'+r.t,r.x+.035,r.y+.035,-.012,r.w-.07,r.d-.07,.034,r.color);
  const win=['living','kitchen','bed'].includes(r.t),middle=r.x+r.w/2,span=Math.min(r.w*.48,1.55);
  const window=win?{kind:'window',from:middle-span/2,to:middle+span/2,height:2.12}:null;
  if(edgeClose(r.y,0))segment('x',0,r.x,r.x+r.w,entry.rooms[0]===i?entry:window,true);
  if(edgeClose(r.y+r.d,D))segment('x',D,r.x,r.x+r.w,window,true);
  if(edgeClose(r.x,0))segment('y',0,r.y,r.y+r.d,null,true);
  if(edgeClose(r.x+r.w,W))segment('y',W,r.y,r.y+r.d,null,true);
  for(let j=i+1;j<R.length;j++){
   const b=crossBorder(r,R[j]);if(!b)continue;
   const o=p.openings.find(o=>o.kind==='interior'&&o.rooms.includes(i)&&o.rooms.includes(j));
   segment(b.axis,b.fixed,b.from,b.to,o,false);
  }
 });
 if(roof)box('flat-concept-roof',-.28,-.28,H,W+.56,D+.56,.19,'#39675b');
 return out;
}
function comfortableWidth(left,right){const w=left+right;return Math.min(w+1.6,w/.84);}
function minimumConceptArea(c){
 const living='living',rest=['kitchen',...Array(c.bed).fill('bed'),...Array(c.bath).fill('bath'),...(c.utility?['utility']:[])];
 let best=Infinity;
 for(let mask=0;mask<(1<<rest.length)-1;mask++){
  const d=[ROOM_DEPTH[living],0],w=[ROOM_WIDTH[living],0];
  for(let i=0;i<rest.length;i++){const r=rest[i],j=mask>>i&1?0:1;d[j]+=ROOM_DEPTH[r];w[j]=Math.max(w[j],ROOM_WIDTH[r]);}
  best=Math.min(best,comfortableWidth(...w)*Math.max(...d));
 }
 return Math.max(45,Math.ceil(best-1e-7));
}
// Concept-only zoning. In this engine every room has its own direct hall door;
// measure the unobstructed rectilinear route between door centres via that hall.
function bathZoning(p){
 if(isCross(p))return crossBath(p);
 const rooms=p?.rooms||[],baths=rooms.map((r,i)=>r.t==='bath'?i:-1).filter(i=>i>=0);
 if(baths.length<2)return {ok:true,guest:null,family:null,score:0};
 const hall=rooms.findIndex(r=>r.t==='hall'),door=new Map();let entry;
 if(hall<0)return {ok:false};
 for(const o of p.openings||[]){
  if(o.kind==='entrance'&&o.axis==='x'&&o.rooms?.[0]===hall)entry=[(o.from+o.to)/2,o.fixed];
  if(o.kind==='interior'&&o.axis==='y'&&o.rooms?.[1]===hall)door.set(o.rooms[0],[o.fixed,(o.from+o.to)/2]);
 }
 const indices=(...types)=>rooms.map((r,i)=>types.includes(r.t)?i:-1).filter(i=>i>=0);
 const common=indices('living','kitchen'),beds=indices('bed');
 if(!entry||!common.length||!beds.length||[...common,...beds,...baths].some(i=>!door.has(i)))return {ok:false};
 return zoneDoors(rooms,p.depth,baths,common,beds,entry,door);
}
function zoneDoors(rooms,D,baths,common,beds,entry,door){
 const d=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1]);
 const near=(i,set)=>Math.min(...set.map(j=>d(door.get(i),door.get(j))));
 const firstBed=Math.min(...beds.map(i=>door.get(i)[1])), kitchen=common.find(i=>rooms[i].t==='kitchen');
 const wet=rooms.map((r,i)=>r.t==='utility'||r.t==='kitchen'?i:-1).filter(i=>i>=0),center=i=>[rooms[i].x+rooms[i].w/2,rooms[i].y+rooms[i].d/2];
 const shared=(i,j)=>{
  const a=rooms[i],b=rooms[j],e=1e-6;
  const x=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),y=Math.min(a.y+a.d,b.y+b.d)-Math.max(a.y,b.y);
  return (Math.abs(x)<e&&y>.2)||(Math.abs(y)<e&&x>.2);
 };
 let best=null;
 for(const guest of baths)for(const family of baths){
  if(guest===family||baths.some(i=>i!==guest&&shared(guest,i)))continue;
  const g=door.get(guest),f=door.get(family),entryDistance=d(g,entry),commonDistance=near(guest,common),
    familyBedDistance=near(family,beds),guestBedDistance=near(guest,beds),separation=d(g,f);
  if(g[1]-entry[1]>D*.46||g[1]>=firstBed-.12||commonDistance>Math.max(3,D*.36)||
     kitchen!=null&&door.get(kitchen)[1]>firstBed-.03||
     f[1]-g[1]<Math.max(1.12,Math.min(2.45,D*.18))||separation<Math.max(1.65,Math.min(2.9,D*.23))||
     familyBedDistance>Math.max(2.85,D*.36)||familyBedDistance+.18>guestBedDistance)continue;
  // Optional proximity preference only; not a model of pipe routing or code.
  const wetHint=wet.length?baths.reduce((s,i)=>s+Math.min(...wet.map(j=>d(center(i),center(j)))),0)/baths.length:0;
  const score=(entryDistance+commonDistance*.65+familyBedDistance*.95+wetHint*.075)/D;
  if(!best||score<best.score)best={ok:true,guest,family,entryDistance,commonDistance,familyBedDistance,guestBedDistance,separation,score};
 }
 return best||{ok:false};
}
function labelBathZones(p){
 const z=bathZoning(p);if(!z.ok||z.guest===null)return p;
 return {...p,rooms:p.rooms.map((r,i)=>r.t==='bath'?{...r,n:i===z.guest?'Гостевой санузел':i===z.family?'Семейный санузел':'Дополнительный санузел'}:r)};
}
function conceptPlan(A,h,v,bounds,R){
 const {W,D,lW,xr}=bounds;
 const plan={schema:'shanyraq.concept/1',source:'procedural',area:A,width:W,depth:D,height:h,lW,xr,variant:v,rooms:R};
 const middle=(lW+xr)/2,hallId=R.findIndex(r=>r.t==='hall');
 plan.openings=[{kind:'entrance',axis:'x',fixed:0,from:middle-.485,to:middle+.485,height:2.12,rooms:[hallId]}];
 R.forEach((r,i)=>{if(i!==hallId){const c=r.y+r.d/2,span=Math.min(.9,r.d*.55);plan.openings.push({kind:'interior',axis:'y',fixed:r.x===0?lW:xr,from:c-span/2,to:c+span/2,height:2.06,rooms:[i,hallId]});}});
 return plan;
}
function placedSides(sides,bounds,weights){
 const {W,D,cw,lW,xr}=bounds,R=[];
 sides.forEach((side,i)=>{
  let y=0;const min=side.reduce((n,r)=>n+ROOM_DEPTH[r.t],0),extra=Math.max(0,D-min);
  const sum=side.reduce((n,r)=>n+weights.get(r),0),w=i?W-xr:lW;
  side.forEach((r,j)=>{const end=j===side.length-1?D:y+ROOM_DEPTH[r.t]+extra*weights.get(r)/sum;
    R.push({...r,x:i?xr:0,y,w,d:end-y,area:w*(end-y)});y=end;
  });
 });
 R.push({t:'hall',n:'Коридор',color:kinds.hall[1],x:lW,y:0,w:cw,d:D,area:cw*D});
 return R;
}
function zonedVariant(candidates,all,baths,A,h,v,swing){
 const base={living:8,kitchen:4,bed:3,bath:.22,utility:.4};
 const weights=new Map(all.map(r=>[r,base[r.t]*Math.exp(swing(.48))]));
 const publicOrder=v===1||v===4?['kitchen','living']:['living','kitchen'];
 const preference=v===1||v===3?2:v===2?1:0;
 let best=null;
 // Deduplicate masks that differ only by the original bedroom/bath numbering.
 const signatures=new Set();
 for(const bounds of candidates.sort((a,b)=>a.score-b.score)){
  const signature=bounds.s[0].map(r=>r.t).sort().join(',');
  if(signatures.has(signature))continue;signatures.add(signature);
  // Nonnegative zoning cost permits an early exit once a better layout cannot win.
  if(best&&bounds.score-.48>=best.score)break;
  for(const guest of baths){
   if(baths.find(r=>bounds.s[0].includes(r)===bounds.s[0].includes(guest))!==guest)continue;
   for(const family of baths){
    if(guest===family||baths.find(r=>r!==guest&&bounds.s[0].includes(r)===bounds.s[0].includes(family))!==family)continue;
    for(const pattern of [0,1,2,3,4,5]){
     const sides=bounds.s.map(side=>{
      const pub=publicOrder.map(t=>side.find(r=>r.t===t)).filter(Boolean),privateRooms=side.filter(r=>r.t==='bed'),
        util=side.find(r=>r.t==='utility'),extra=side.filter(r=>r.t==='bath'&&r!==guest&&r!==family);
      const front=pattern===2&&util?[util,...pub]:pub.slice();
      if(side.includes(guest))front.splice(pattern===0||pattern===4?0:Math.min(1,front.length),0,guest);
      if(util&&pattern!==2&&pattern!==5)front.push(util);
      if(pattern===5&&util)privateRooms.unshift(util);
      if(side.includes(family)){
       const position=pattern===0||pattern===3?privateRooms.length:pattern===1||pattern===4?Math.max(0,privateRooms.length-1):Math.min(1,privateRooms.length);
       privateRooms.splice(position,0,family);
      }
      if(pattern===4&&extra.length)privateRooms.unshift(...extra);else privateRooms.push(...extra);
      return [...front,...privateRooms];
     });
     const R=placedSides(sides,bounds,weights),p=conceptPlan(A,h,v,bounds,R),z=bathZoning(p);
     if(!z.ok)continue;
     const score=bounds.score+z.score*.75+Math.abs(preference-pattern%3)*.072+swing(.48);
     if(!best||score<best.score)best={p,score};
    }
   }
  }
 }
 if(!best)throw Error('В этих габаритах не удалось развести гостевой и семейный санузлы. Увеличьте площадь или измените габариты.');
 return labelBathZones(best.p);
}
function generate(c,v=0,seed=0,limits={}){
 let rng=Number(seed)>>>0;
 const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296;};
 const swing=k=>seed?(random()*2-1)*k:0;
 const A=Number(c.area), beds=Number(c.bed), baths=Number(c.bath);
 if(!Number.isFinite(A)||A<45||A>240||!Number.isInteger(beds)||beds<1||beds>5||!Number.isInteger(baths)||baths<1||baths>3) throw Error('Укажи площадь 45–240 м², 1–5 спален и 1–3 санузла.');
 if(![0,1,2,3,4].includes(v)) throw Error('Неизвестный вариант.');
 const h=2.72;
 const weights=(t,n)=>Array.from({length:n},(_,i)=>({t,n:kinds[t][0]+(n>1?' '+(i+1):''),w:kinds[t][2],color:kinds[t][1]}));
 const bat=weights('bath',baths), bed=weights('bed',beds), util=weights('utility',c.utility?1:0);
 const l=weights('living',1)[0], k=weights('kitchen',1)[0], all=[l,k,...bed,...bat,...util];
 const req=ROOM_DEPTH,wide=ROOM_WIDTH;
 const target=[1.02,1.25,.86,1.44,.73][v]*Math.exp(swing(.24)),ideal=Math.sqrt(A*target),balance=[.50,.53,.48,.44,.57][v]+swing(.095);
 const masks=1<<(all.length-1);
 let best=null;const candidates=[];
 // Anchor the living room on one side; compare every distribution before picking the footprint.
 for(let mask=0;mask<masks-1;mask++){
  const s=[[l],[]], depths=[req.living,0], widths=[wide.living,0];
  for(let i=1;i<all.length;i++){
   const j=((mask>>(i-1))&1)?0:1,r=all[i];
   s[j].push(r);depths[j]+=req[r.t];widths[j]=Math.max(widths[j],wide[r.t]);
  }
  const minW=Math.max(comfortableWidth(...widths),limits.depth==null?0:A/limits.depth),maxW=Math.min(A/Math.max(...depths),limits.width??Infinity);
  if(minW>maxW+1e-7)continue;
  const W=Math.min(maxW,Math.max(minW,ideal)),D=A/W,cw=Math.min(1.6,W*.16),free=W-cw;
  const lW=Math.min(free-widths[1],Math.max(widths[0],free*balance)),xr=lW+cw;
  const shape=Math.abs(Math.log(W/D/target));
  const imbalance=Math.abs(depths[0]-depths[1])/D;
  const together=s[0].includes(k), firstBeds=s[0].filter(x=>x.t==='bed').length;
  const style=v===0?Number(!together)*.8+firstBeds*.19:v===1?Number(together)*.6+Math.abs(firstBeds-beds*.4)*.23:v===2?Number(together)*.35+Math.abs(firstBeds-beds*.64)*.23:v===3?Number(!together)*.45+Math.abs(firstBeds-beds*.5)*.25:Number(together)*.32+Math.abs(firstBeds-beds*.54)*.25;
  const score=shape*1.9+imbalance*.56+style+swing(.73);
  if(baths>1)candidates.push({s,W,D,cw,lW,xr,score});
  if(!best||score<best.score)best={s,W,D,cw,lW,xr,score};
 }
 if(!best)throw Error('Для просторных комнат увеличьте площадь или сократите их количество.');
 if(baths>1)return zonedVariant(candidates,all,bat,A,h,v,swing);
 const {s:sides,W,D,cw,lW,xr}=best,R=[];
 const add=(r,x,y,w,d)=>R.push({...r,x,y,w,d,area:w*d});
 sides.forEach((side,i)=>{
  const priority=v===2?{bath:0,utility:1,living:2,kitchen:3,bed:4}:v===3?{living:0,bed:1,kitchen:2,bath:3,utility:4}:v===4?{kitchen:0,utility:1,bath:2,bed:3,living:4}:{living:0,kitchen:1,bed:2,bath:3,utility:4};
  const order=new Map(side.map((r,i)=>[r,seed?swing(4):i*.0001]));
  side.sort((a,b)=>priority[a.t]-priority[b.t]+order.get(a)-order.get(b));
  let y=0;
  const min=side.reduce((n,r)=>n+req[r.t],0),extra=Math.max(0,D-min);
  const weight={living:8,kitchen:4,bed:3,bath:.22,utility:.4};
  const weights=side.map(r=>weight[r.t]*Math.exp(swing(.48))),sum=weights.reduce((a,b)=>a+b,0);
  side.forEach((r,j)=>{const end=j===side.length-1?D:y+req[r.t]+extra*weights[j]/sum;add(r,i?xr:0,y,i?W-xr:lW,end-y);y=end;});
 });
 add({t:'hall',n:'Коридор',color:kinds.hall[1]},lW,0,cw,D);
 return conceptPlan(A,h,v,best,R);
}
function mesh(p,roof=false){
 if(isCross(p))return crossMesh(p,roof);
 const {width:W,depth:D,height:H,lW,xr,rooms:R}=p, out=[], T=.145, I=.115;
 function box(name,x,y,z,w,d,h,color){if(Math.min(w,d,h)>1e-5)out.push({name,x,y,z,w,d,h,color});}
 function vs(name,x,y0,y1,t,z,h,col){box(name,x-t/2,y0,z,t,y1-y0,h,col);}
 function hs(name,y,x0,x1,t,z,h,col){box(name,x0,y-t/2,z,x1-x0,t,h,col);}
 const outer='#e1d6bb', inner='#e7e2d8';
 box('foundation',-.08,-.08,-.24,W+.16,D+.16,.23,'#a89a84');
 const front=p.openings.find(d=>d.kind==='entrance');
 hs('front-wall',front.fixed,0,front.from,T,0,H,outer);hs('front-wall',front.fixed,front.to,W,T,0,H,outer);hs('entry-lintel',front.fixed,front.from,front.to,T,front.height,H-front.height,outer);
 hs('back-wall',D,0,W,T,0,H,outer);
 for(const [i,r] of R.entries()){
   box('floor-'+r.t,r.x+.035,r.y+.035,-.012,r.w-.07,r.d-.07,.034,r.color);
   if(r.t==='hall')continue;
   const left=r.x===0, exterior=left?0:W, m=r.y+r.d/2;
   const win=Math.min(r.d*.46,1.6), op=p.openings.find(o=>o.kind==='interior'&&o.rooms[0]===i);
   if(!['bath','utility'].includes(r.t)){
      vs('outer-side',exterior,r.y,m-win/2,T,0,H,outer);vs('outer-side',exterior,m+win/2,r.y+r.d,T,0,H,outer);
      vs('window-sill',exterior,m-win/2,m+win/2,T,0,.95,outer);
      vs('window-header',exterior,m-win/2,m+win/2,T,2.12,H-2.12,outer);
      vs('window-glass',exterior,m-win/2,m+win/2,.025,.98,1.1,'#94b9bb');
   }else vs('outer-side',exterior,r.y,r.y+r.d,T,0,H,outer);
   vs('inner-wall',op.fixed,r.y,op.from,I,0,H,inner);vs('inner-wall',op.fixed,op.to,r.y+r.d,I,0,H,inner);
   vs('inner-lintel',op.fixed,op.from,op.to,I,op.height,H-op.height,inner);
   if(r.y>1e-6)hs('partition',r.y,r.x,r.x+r.w,I,0,H,inner);
 }
 if(roof)box('flat-concept-roof',-.28,-.28,H,W+.56,D+.56,.19,'#39675b');
 return out;
}
const V=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const faces=[[3,2,1,0],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];
function vertices(b){return V.map(([i,j,k])=>[b.x+i*b.w,b.y+j*b.d,b.z+k*b.h]);}
function obj(p,roof){let str='# IRGE | concept model | metres | not construction documentation\n',base=1;for(const b of mesh(p,roof)){str+='o '+b.name+'_'+base+'\n';for(const [x,y,z] of vertices(b))str+='v '+x.toFixed(5)+' '+z.toFixed(5)+' '+(-y).toFixed(5)+'\n';for(const f of faces)str+='f '+f.map(x=>x+base).join(' ')+'\n';base+=8;}return str;}
function audit(p){
 const R=p.rooms, a=R.reduce((s,r)=>s+r.area,0), EPS=1e-7;
 const issues=[];if(Math.abs(a-p.area)>1e-5)issues.push('area');
 for(let i=0;i<R.length;i++){const r=R[i];if([r.x,r.y,r.w,r.d].some(x=>!Number.isFinite(x))||r.w<=0||r.d<=0||r.x<-EPS||r.y<-EPS||r.x+r.w>p.width+EPS||r.y+r.d>p.depth+EPS)issues.push('bounds');
 for(let j=i+1;j<R.length;j++){const t=R[j]; if(Math.min(r.x+r.w,t.x+t.w)-Math.max(r.x,t.x)>EPS&&Math.min(r.y+r.d,t.y+t.d)-Math.max(r.y,t.y)>EPS)issues.push('overlap');}}
 return issues;
}
if(typeof module!=='undefined')module.exports={generate,mesh,obj,audit,minimumConceptArea,bathZoning,labelBathZones,generateCross,isCross,crossBorder};
