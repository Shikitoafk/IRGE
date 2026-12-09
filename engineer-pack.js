'use strict';
const IRGEPack=(()=>{
 const encode=new TextEncoder(),crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 const u16=(v,i,n)=>v.setUint16(i,n,true),u32=(v,i,n)=>v.setUint32(i,n,true);
 const crc=data=>{let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
 function zip(files){
  let pos=0,centralSize=0;const body=[],central=[];
  for(const [filename,content] of files){
   const n=encode.encode(filename),d=encode.encode(content),stamp=crc(d),h=new Uint8Array(30+n.length),c=new Uint8Array(46+n.length),v=new DataView(h.buffer),w=new DataView(c.buffer);
   u32(v,0,0x04034b50);u16(v,4,20);u16(v,6,0x800);u16(v,12,33);u32(v,14,stamp);u32(v,18,d.length);u32(v,22,d.length);u16(v,26,n.length);h.set(n,30);
   u32(w,0,0x02014b50);u16(w,4,20);u16(w,6,20);u16(w,8,0x800);u16(w,14,33);u32(w,16,stamp);u32(w,20,d.length);u32(w,24,d.length);u16(w,28,n.length);u32(w,42,pos);c.set(n,46);
   body.push(h,d);central.push(c);pos+=h.length+d.length;centralSize+=c.length;
  }
  const end=new Uint8Array(22),z=new DataView(end.buffer);u32(z,0,0x06054b50);u16(z,8,files.length);u16(z,10,files.length);u32(z,12,centralSize);u32(z,16,pos);
  const out=new Uint8Array(pos+centralSize+end.length);let i=0;for(const part of [...body,...central,end]){out.set(part,i);i+=part.length;}
  return out;
 }
 const n=x=>Number(x.toFixed(3));
 function csv(p,language='ru',roomName=r=>r.n){
  const f=x=>x.toFixed(2).replace('.',',');
  if(language==='en'){
   const escape=value=>'"'+String(value).replaceAll('"','""')+'"';
   const rows=[['Room','Concept width, m','Concept depth, m','Concept area, m²'],...p.rooms.map(r=>[roomName(r),r.w.toFixed(2),r.d.toFixed(2),r.area.toFixed(2)])];
   return '\ufeff'+rows.map(row=>row.map(escape).join(',')).join('\r\n')+'\r\n';
  }
  const rows=[['Помещение','Условный размер X, м','Условный размер Y, м','Площадь эскиза, м²'],...p.rooms.map(r=>[r.n,f(r.w),f(r.d),f(r.area)])];
  return '\ufeff'+rows.map(row=>row.join(';')).join('\r\n')+'\r\n';
 }
 function files(p,{drawing,model,language='ru',roomName}){
  const structure={schema:'irge.concept-handoff/1',unit:'m',status:'concept-not-for-construction',levels:1,geometry:{width:n(p.width),depth:n(p.depth),height:n(p.height),conceptFootprintSqM:n(p.area)},rooms:p.rooms.map(({t,n:name,x,y,w,d,area})=>({type:t,name,x:n(x),y:n(y),width:n(w),depth:n(d),conceptAreaSqM:n(area)})),openings:p.openings.map(({kind,axis,fixed,from,to,height,rooms})=>({kind,axis,fixed:n(fixed),from:n(from),to:n(to),height:n(height),roomIndices:[...rooms]}))};
  const readme=[
   'IRGE · концепция для обсуждения с инженером',
   'Этот набор описывает один выбранный одноэтажный эскиз. Не использовать для строительства, оформления разрешений или расчёта сметы без профессиональной проверки.',
   '01-plan.svg — план, размеры и проёмы. 02-model.obj — объём без крыши. 03-rooms.csv — ведомость помещений. 04-concept.json — проектные координаты стен и дверей в метрах, индексы помещений с нуля.',
   'Площадь по контуру эскиза: '+p.area.toFixed(2)+' м². Это не измеренная полезная площадь и не площадь участка.',
   'Перед проектированием подтвердить: границы, ориентацию и рельеф участка; грунты и местные ограничения; несущие конструкции и инженерные сети; чистовые размеры, доступность и места подключения сантехники.',
   'Смету и объёмы материалов подтвердить отдельно: учитывать конструкцию, проёмы, кровлю, грунт и фундамент, доставку, работы, наружные сети и подключения.',
   'Фото участка, контактные данные, история переписки, введённый город, бюджет и ставки не входят в архив.'
  ].join('\n\n');
  const englishNotes=[
   'IRGE · Preliminary concept for professional review',
   'This package describes one selected single-story concept. It is not a certified construction drawing set. Do not use it for construction, permit applications, or purchasing without verification by a qualified local professional.',
   '01-plan.svg shows the layout and openings. 02-model.obj contains the roof-off geometry. 03-rooms.csv lists preliminary room measurements in metric units. 04-concept.json uses meters, with zero-based room indices.',
   'Concept footprint: '+p.area.toFixed(2)+' m² measured at the outside of the concept. This is not measured livable floor area or lot area.',
   'Confirm the site survey, setbacks, structure, foundations, utilities, accessibility, and construction requirements with a qualified local professional.',
   'Your lot photo, conversation, contact information, region, budget, and rates are excluded.'
  ].join('\n\n');
  return [['00-readme.txt',language==='en'?englishNotes:readme],['01-plan.svg',drawing],['02-model.obj',model],['03-rooms.csv',csv(p,language,roomName)],['04-concept.json',JSON.stringify(structure,null,2)]];
 }
 return Object.freeze({zip,files,csv});
})();
if(typeof module!=='undefined')module.exports=IRGEPack;
