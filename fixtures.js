'use strict';
// Small, dimensioned interior blocks. Never used as engineering or equipment specifications.
function roomFixtures(p){
 const out=[],add=(name,x,y,z,w,d,h,color)=>{if(Math.min(w,d,h)>0)out.push({name,x,y,z,w,d,h,color});};
 const stone='#f0e9db', porcelain='#f8f5eb', hardware='#3c4240', wood='#9c7656';
 let bath=0;
 for(const [roomIndex,r] of p.rooms.entries()){
  if(r.t!=='bath'&&r.t!=='kitchen')continue;
  const inset=.13, south=r.y+inset, depth=r.d-2*inset, span=r.w-2*inset;
  // Orient the row away from the corridor, leaving the door end clear.
  const left=r.x===0;
  const x=(u,w)=>left?r.x+inset+u:r.x+r.w-inset-u-w;
  const reverse=p.layout==='cross-hall'&&p.openings.some(o=>o.kind==='interior'&&o.rooms[0]===roomIndex&&o.axis==='x'&&Math.abs(o.fixed-r.y)<1e-6);
  const B=(n,u,y,z,w,d,h,c)=>add(n,x(u,w),reverse?south+depth-y-d:south+y,z,w,d,h,c);
  if(r.t==='bath'){
   const i=bath++, guest=r.n==='Гостевой санузел', tub=r.n==='Семейный санузел'||i===0&&!guest&&r.n!=='Дополнительный санузел';
   const mainW=guest?0:Math.min(tub?1.52:.86,span*.47),mainD=Math.min(tub?.71:.82,depth*.66);
   if(tub){
    B('bath-shell',0,0,.08,mainW,mainD,.35,stone);
    B('bath-waterline',.07,.08,.431,mainW-.14,mainD-.16,.008,'#ccd6d0');
    B('bath-rim',0,0,.43,mainW,.072,.047,porcelain);B('bath-rim',0,mainD-.072,.43,mainW,.072,.047,porcelain);
    B('bath-rim',0,.072,.43,.082,mainD-.144,.047,porcelain);B('bath-rim',mainW-.082,.072,.43,.082,mainD-.144,.047,porcelain);
    B('bath-mixer',.12,.12,.479,.035,.035,.10,hardware);
   }else if(!guest){
    B('shower-tray',0,0,.025,mainW,mainD,.08,porcelain);
    B('shower-panel',0,.02,.10,.035,mainD-.06,1.88,'#9caeaa');
    B('shower-rail',.075,.05,.17,.035,.04,1.75,hardware);
    B('shower-head',.075,.08,1.86,.05,.19,.026,hardware);
   }
   if(span-mainW>=.89){
    const u=mainW+.21;
    B('toilet-pedestal',u+.06,.13,.02,.29,.40,.33,porcelain);
    B('toilet-cistern',u,.0,.24,.41,.16,.51,porcelain);
    B('toilet-seat',u,.14,.35,.41,.45,.085,porcelain);
    B('toilet-seat',u+.047,.59,.35,.32,.060,.08,porcelain);
    B('toilet-waterline',u+.075,.237,.437,.26,.30,.007,'#b9c3bd');
   }
   if(span-mainW>=1.53){
    const u=mainW+.83;
    B('bath-vanity',u,0,.055,.49,.39,.71,wood);
    B('bath-basin',u-.015,0,.765,.52,.42,.075,porcelain);
    B('bath-basin',u+.035,.09,.842,.41,.245,.006,'#cbd3ce');
    B('bath-tap',u+.22,.045,.84,.035,.04,.12,hardware);
   }else if(reverse&&tub&&depth>=2.2){
    B('bath-vanity',0,1.05,.055,.40,.49,.71,wood);
    B('bath-basin',0,1.05,.765,.43,.52,.075,porcelain);
    B('bath-basin',.08,1.12,.842,.26,.37,.006,'#cbd3ce');
    B('bath-tap',.07,1.22,.84,.035,.04,.12,hardware);
   }
  }else{
   const run=Math.min(span*.67,3.1),D=Math.min(.62,depth*.29);
   B('kitchen-plinth',.03,.02,0,run-.06,D-.03,.09,hardware);
   const doors=Math.max(2,Math.round(run/.56)),portion=run/doors;
   for(let i=0;i<doors;i++){
    B('kitchen-cabinet',i*portion+.008,0,.09,portion-.016,D,.75,i%2?wood:'#a58262');
    B('kitchen-handle',i*portion+.10,D-.006,.71,.13,.025,.018,hardware);
   }
   B('kitchen-worktop',0,0,.84,run,D+.024,.065,stone);
   B('kitchen-sink',.22,.13,.907,.43,.34,.012,'#6b7370');
   B('kitchen-sink',.263,.169,.920,.344,.262,.008,'#a2aba4');
   B('kitchen-tap',.42,.11,.92,.04,.04,.17,hardware);
   B('kitchen-hob',run-.76,.095,.908,.54,.44,.021,hardware);
   for(let a=0;a<2;a++)for(let b=0;b<2;b++)B('kitchen-burner',run-.69+a*.23,.154+b*.19,.931,.16,.13,.006,'#78807b');
  }
 }
 return out;
}
function exteriorDetail(p){
 const ent=p.openings.find(o=>o.kind==='entrance'),x=ent.from,w=ent.to-x;
 return [
  {name:'entry-door',x:x+.025,y:-.026,z:.025,w:w-.05,d:.052,h:ent.height-.035,color:'#755139'},
  {name:'entry-glass',x:x+.10,y:-.033,z:1.06,w:w-.20,d:.022,h:.76,color:'#5d797c'},
  {name:'entry-handle',x:x+w-.15,y:-.052,z:.99,w:.04,d:.032,h:.12,color:'#2f3533'}
 ];
}
if(typeof module!=='undefined')module.exports={roomFixtures,exteriorDetail};
