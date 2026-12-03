'use strict';
const IRGEOffer=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const engine=node?require('./engine.js'):{generate,generateCross};
 const match=node?require('./match-cache.js'):IRGEMatch;
 const cacheKey='irge-offers-v2',slots=36;
 let ephemeral=[];
 function validId(id){return typeof id==='string'&&/^[a-z0-9-]{10,80}$/i.test(id);}
 function id(){if(typeof crypto!=='undefined'&&crypto.randomUUID)return crypto.randomUUID();return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);}
 function hash(s){let n=2166136261;for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619);return n>>>0||1;}
 function fingerprint(p){return p.rooms.map(r=>[r.t,...[r.x,r.y,r.w,r.d].map(a=>Math.round(a*10))].join(':')).sort().join('|');}
 function topology(p){if(p.layout==='cross-hall')return 'cross:'+p.rooms.map(r=>r.t).join(',');return [0,1].map(i=>p.rooms.filter(r=>r.t!=='hall'&&(r.x>0?1:0)===i).sort((a,b)=>a.y-b.y).map(r=>r.t).join(',')).join('|');}
 // Same corridor/room sequence mirrored left/right is not another option.
 function functionalTopology(p){if(p.layout==='cross-hall')return topology(p);return [0,1].map(i=>p.rooms.filter(r=>r.t!=='hall'&&(r.x>0?1:0)===i).sort((a,b)=>a.y-b.y).map(r=>r.t==='bath'?r.n:r.t).join(',')).sort().join('|');}
 function unlike(a,b){
  if(fingerprint(a)===fingerprint(b))return false;
  if(topology(a)!==topology(b))return true;
  if(Math.abs(a.width-b.width)>=.48||Math.abs(a.depth-b.depth)>=.48)return true;
  const order=p=>p.rooms.filter(r=>r.t!=='hall').slice().sort((x,y)=>x.x-y.x||x.y-y.y);
  const aa=order(a),bb=order(b);
  return aa.length!==bb.length||aa.some((r,i)=>Math.max(Math.abs(r.x-bb[i].x),Math.abs(r.y-bb[i].y),Math.abs(r.w-bb[i].w),Math.abs(r.d-bb[i].d))>=.48);
 }
 function local(){
  let s=null,rows=ephemeral;
  try{s=localStorage;const x=JSON.parse(s.getItem(cacheKey)||'null');if(Array.isArray(x))rows=x.slice(-slots);}catch{}
  return {get:k=>rows.find(x=>x?.key===k)?.value,history:()=>rows.flatMap(x=>x?.value?.rows?.map(r=>r.plan)||[]),
   put:(k,v)=>{const next=rows.filter(x=>x?.key!==k).slice(-(slots-1));next.push({key:k,value:v});ephemeral=next;try{s?.setItem(cacheKey,JSON.stringify(next));}catch{}return Boolean(s);}};
 }
 function resolve(brief,opts={}){
  const intent=match.normalize(brief,opts),b=intent.brief,requestId=validId(opts.requestId)?opts.requestId:id();
  const key=intent.key+'|'+requestId, offers=opts.offers||local();
  const saved=offers.get(key);
  if(saved&&Array.isArray(saved.rows)&&saved.rows.length<=5&&saved.rows.filter(r=>r.source==='initial').length<=3&&saved.rows.every(r=>match.review(r.plan)&&match.exactRequirements(r.plan,intent,r.source==='initial'?intent.tolerance:0))){
   return {...saved,reused:true,requestId,plans:saved.rows.map(r=>r.plan)};
  }
  const initial=[],topologies=new Set();
  for(const r of match.resolve(b,{...opts,limit:5,initialOnly:true,searchOnly:true}).rows){
   if(!r?.plan)continue;
   const t=functionalTopology(r.plan);if(b.bath>1&&topologies.has(t))continue;
   topologies.add(t);initial.push({...r,source:'initial',catalogueSource:r.source});if(initial.length===3)break;
  }
  const cap=5,rooms=initial.slice(0,3),past=offers.history(intent).filter(p=>{
   if(!match.review(p)||Math.abs(p.area-b.area)>Math.max(10,b.area*.1))return false;
   const counts=t=>p.rooms.filter(r=>r.t===t).length;
   return counts('bed')===b.bed&&counts('bath')===b.bath&&counts('utility')===Number(b.utility);
  }),avoid=[...past,...rooms.map(r=>r.plan)];
  // One distinctly zoned candidate per eligible request. A failed candidate
  // never consumes a slot from the existing, audited straight-hall generator.
  if(typeof engine.generateCross==='function'&&b.bath===2&&!b.utility&&b.bed>=2&&b.bed<=4){
   for(let j=0;j<10;j++){
    let p;try{p=engine.generateCross(b,hash(key+'|cross|'+j),match.bounds(intent,j%2===1));}catch{continue;}
    if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;
    avoid.push(p);topologies.add(functionalTopology(p));rooms.push({id:'new:'+requestId+':cross',plan:p,source:'new',deltaArea:0});break;
   }
  }
  for(let i=0;i<128&&rooms.length<cap;i++){
   let p;try{p=engine.generate(b,i%5,hash(key+'|'+i),match.bounds(intent,i%2===1));}catch{continue;}
   if(!match.review(p)||!match.exactRequirements(p,intent,0)||avoid.some(q=>!unlike(p,q)))continue;
   const t=functionalTopology(p);if(b.bath>1&&topologies.has(t))continue;topologies.add(t);
   const code='new:'+requestId+':'+(i+1);
   avoid.push(p);rooms.push({id:code,plan:p,source:'new',deltaArea:0});
  }
  const value={origin:rooms.length?'offer':'unavailable',rows:rooms,key,requestId,initialCount:initial.length,newCount:rooms.length-initial.length,plans:rooms.map(r=>r.plan),reused:false,areaTolerance:intent.tolerance};
  if(rooms.length){const {plans,...compact}=value;offers.put(key,compact,intent);}
  return value;
 }
 return Object.freeze({resolve,id,validId,fingerprint,unlike,functionalTopology});
})();
if(typeof module!=='undefined')module.exports=IRGEOffer;
