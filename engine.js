const kinds={living:['Гостиная','#dcc3a0',24],kitchen:['Кухня','#c7c9ad',12],bed:['Спальня','#e0d5c3',14],bath:['Санузел','#c7d2cc',5],utility:['Котельная','#d2c5b7',6],hall:['Коридор','#e4dfd5',0]};
function generate(c,v=0){
 const A=Number(c.area), beds=Number(c.bed), baths=Number(c.bath);
 if(!Number.isFinite(A)||A<65||A>240||!Number.isInteger(beds)||beds<1||beds>5||!Number.isInteger(baths)||baths<1||baths>3) throw Error('Укажи площадь 65–240 м², 1–5 спален и 1–3 санузла.');
 if(A<55+beds*10+baths*4+(c.utility?6:0)) throw Error('Для выбранного набора помещений увеличь площадь или убери комнату.');
 if(![0,1,2].includes(v)) throw Error('Неизвестный вариант.');
 const h=2.72;
 const weights=(t,n)=>Array.from({length:n},(_,i)=>({t,n:kinds[t][0]+(n>1?' '+(i+1):''),w:kinds[t][2],color:kinds[t][1]}));
 const bat=weights('bath',baths), bed=weights('bed',beds), util=weights('utility',c.utility?1:0);
 const l=weights('living',1)[0], k=weights('kitchen',1)[0], all=[l,k,...bed,...bat,...util];
 const req={living:3.05,kitchen:2.45,bed:2.59,bath:1.48,utility:1.57}, wide={living:3.25,kitchen:2.55,bed:2.75,bath:1.48,utility:1.57};
 const target=[1.02,1.25,.86][v],ideal=Math.sqrt(A*target),balance=[.50,.53,.48][v];
 const masks=1<<(all.length-1);
 let best=null;
 function comfortableWidth(left,right){
  const needed=left+right;
  return Math.min(needed+1.6,needed/.84); // the hall uses the smaller of 1.6 m or 16% of total width
 }
 // Anchor the living room on one side; compare every distribution before picking the footprint.
 for(let mask=0;mask<masks-1;mask++){
  const s=[[l],[]], depths=[req.living,0], widths=[wide.living,0];
  for(let i=1;i<all.length;i++){
   const j=((mask>>(i-1))&1)?0:1,r=all[i];
   s[j].push(r);depths[j]+=req[r.t];widths[j]=Math.max(widths[j],wide[r.t]);
  }
  const minW=comfortableWidth(...widths),maxW=A/Math.max(...depths);
  if(minW>maxW+1e-7)continue;
  const W=Math.min(maxW,Math.max(minW,ideal)),D=A/W,cw=Math.min(1.6,W*.16),free=W-cw;
  const lW=Math.min(free-widths[1],Math.max(widths[0],free*balance)),xr=lW+cw;
  const shape=Math.abs(Math.log(W/D/target));
  const imbalance=Math.abs(depths[0]-depths[1])/D;
  const together=s[0].includes(k), firstBeds=s[0].filter(x=>x.t==='bed').length;
  const style=v===0?Number(!together)*.8+firstBeds*.19:v===1?Number(together)*.6+Math.abs(firstBeds-beds*.4)*.23:Number(together)*.35+Math.abs(firstBeds-beds*.64)*.23;
  const score=shape*1.9+imbalance*.56+style;
  if(!best||score<best.score)best={s,W,D,cw,lW,xr,score};
 }
 if(!best)throw Error('Для просторных комнат увеличьте площадь или сократите их количество.');
 const {s:sides,W,D,cw,lW,xr}=best,R=[];
 const add=(r,x,y,w,d)=>R.push({...r,x,y,w,d,area:w*d});
 sides.forEach((side,i)=>{
  const priority=v===2?{bath:0,utility:1,living:2,kitchen:3,bed:4}:{living:0,kitchen:1,bed:2,bath:3,utility:4};
  side.sort((a,b)=>priority[a.t]-priority[b.t]);
  let y=0;
  const min=side.reduce((n,r)=>n+req[r.t],0),extra=Math.max(0,D-min);
  const weight={living:8,kitchen:4,bed:3,bath:.22,utility:.4};
  const sum=side.reduce((n,r)=>n+weight[r.t],0);
  side.forEach((r,j)=>{const end=j===side.length-1?D:y+req[r.t]+extra*weight[r.t]/sum;add(r,i?xr:0,y,i?W-xr:lW,end-y);y=end;});
 });
 add({t:'hall',n:'Коридор',color:kinds.hall[1]},lW,0,cw,D);
 const plan={schema:'shanyraq.concept/1',source:'procedural',area:A,width:W,depth:D,height:h,lW,xr,variant:v,rooms:R};
 const middle=(lW+xr)/2, hallId=R.findIndex(r=>r.t==='hall');
 plan.openings=[{kind:'entrance',axis:'x',fixed:0,from:middle-.485,to:middle+.485,height:2.12,rooms:[hallId]}];
 R.forEach((r,i)=>{if(i!==hallId){const c=r.y+r.d/2,span=Math.min(.9,r.d*.55);plan.openings.push({kind:'interior',axis:'y',fixed:r.x===0?lW:xr,from:c-span/2,to:c+span/2,height:2.06,rooms:[i,hallId]});}});
 return plan;
}
function mesh(p,roof=false){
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
if(typeof module!=='undefined')module.exports={generate,mesh,obj,audit};
