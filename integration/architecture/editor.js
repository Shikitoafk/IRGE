'use strict';

const el=id=>document.getElementById(id);
const api='/api/architecture/projects';
const projectId=new URLSearchParams(location.search).get('project');
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const format=(value,unit)=>number.format(value)+' '+unit;
const modes={ plan:'plan-mode', scene:'scene-mode' };
const operations={moveDoor:'Дверь',resizePartition:'Размер',swapAdjacentRooms:'Комнаты',changeExterior:'Фасад'};
const presetNames={reference:'Минеральная штукатурка · плоская крыша','timber-gable':'Дерево · двускатная крыша',
  'mineral-mono':'Минеральная отделка и камень · односкатная крыша'};
let current,presets,view='plan',frame;

async function request(path,data){
  const response=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const payload=await response.json();
  if(!response.ok) throw new Error(payload.message);
  return payload;
}
function message(text,error=false){
  el('status').textContent=text;
  el('status').dataset.error=error;
}
function option(value, label){
  return new Option(label,value);
}
function svgElement(tag,properties,text){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(properties)) node.setAttribute(key,value);
  if(text) node.textContent=text;
  return node;
}
function plan(edition){
  const {width,depth,rooms,openings}=edition.plan2d.plan;
  const svg=svgElement('svg',{viewBox:`-.4 -.4 ${width+.8} ${depth+.8}`,role:'img','aria-label':'План текущей версии',
    'data-geometry-hash':edition.geometryHash,'data-revision':edition.id});
  for(const room of rooms){
    svg.append(svgElement('rect',{x:room.x,y:room.y,width:room.w,height:room.d,fill:room.color,stroke:'#202433','stroke-width':.055}));
    svg.append(svgElement('text',{x:room.x+room.w/2,y:room.y+room.d/2,'text-anchor':'middle','font-size':Math.min(.28,room.w/9)},room.n));
  }
  for(const o of openings){
    const [x1,y1,x2,y2]=o.axis==='x'?[o.from,o.fixed,o.to,o.fixed]:[o.fixed,o.from,o.fixed,o.to];
    svg.append(svgElement('line',{x1,y1,x2,y2,stroke:'#4859da','stroke-width':.075}));
  }
  el('plan').replaceChildren(svg);
}
function budget(edition){
  const {status,q,total,facade,roof}=edition.budget;
  const items=[['Площадь',format(q.footprint,'м²')],['Фасады',format(q.netFacadeM2,'м²')],
    ['Покрытие крыши',format(q.roofCoverM2,'м²')],['Перегородки',format(q.partitionRunM,'м')],['Внутренние двери',String(q.interiorDoorCount)]];
  if(status==='quoted') items.push(['По заданным ставкам',format(total[0],'₸')+' – '+format(total[1],'₸')]);
  const container=el('budget');
  container.dataset.revision=edition.id;
  container.dataset.geometryHash=edition.geometryHash;
  container.dataset.facade=facade;
  container.dataset.roof=roof;
  container.replaceChildren(...items.map(([label,value])=>{
    const row=document.createElement('div'),name=document.createElement('dt'),amount=document.createElement('dd');
    name.textContent=label; amount.textContent=value; row.append(name,amount);
    return row;
  }));
  el('budget-note').textContent=status==='quoted'?'Ставки за м². Фасад и крыша отдельно не оценены.':'Показаны объёмы. Стоимость зависит от ставок проекта.';
}
function labeled(label,input,name){
  const wrapper=document.createElement('label');
  wrapper.textContent=label;
  input.name=name; input.required=true;
  wrapper.append(input);
  return wrapper;
}
function parameters(){
  const panel=el('parameters'), {houseSpec:{p},appearance}=current.revision;
  const select=(label,name,items)=>{
    const input=document.createElement('select');
    input.replaceChildren(...items.map(([value,text])=>option(value,text)));
    panel.append(labeled(label,input,name));
    return input;
  };
  const numeric=(label,name,value)=>{
    const input=document.createElement('input');
    Object.assign(input,{type:'number',min:'0',step:'.001',value:String(value)});
    panel.append(labeled(label,input,name));
    return input;
  };
  panel.replaceChildren();
  const type=el('operation').value;
  if(type==='moveDoor'){
    const gate=select('Дверь','openingIndex',p.openings.map((o,i)=>[i,o.rooms.map(n=>p.rooms[n].n).join(' ↔ ')]));
    const value=()=>((p.openings[gate.value].from+p.openings[gate.value].to)/2).toFixed(3);
    const center=numeric('Центр проёма по стене, м','centerM',value());
    gate.onchange=()=>{center.value=value();};
  }else if(type==='changeExterior'){
    const appearanceControl=select('Фасад и крыша','preset',Object.keys(presets).map(key=>[key,presetNames[key]]));
    appearanceControl.value=appearance.preset;
  }else{
    const rooms=p.rooms.flatMap((r,i)=>r.t==='hall'?[]:[[i,r.n]]);
    const a=select('Комната','roomIndex',rooms), b=select('Соседняя комната','neighborIndex',rooms);
    const size=type==='resizePartition'?numeric('Новый размер поперёк общей стены, м','sizeM',''):null;
    const neighbor=()=>{
      const r=p.rooms[a.value];
      const equal=(x,y)=>Math.abs(x-y)<1e-6;
      const candidates=rooms.filter(([i])=>{
        if(Number(a.value)===i) return false;
        const t=p.rooms[i];
        const vertical=(equal(r.x+r.w,t.x)||equal(t.x+t.w,r.x))&&Math.min(r.y+r.d,t.y+t.d)>Math.max(r.y,t.y);
        const horizontal=(equal(r.y+r.d,t.y)||equal(t.y+t.d,r.y))&&Math.min(r.x+r.w,t.x+t.w)>Math.max(r.x,t.x);
        return size?vertical&&equal(r.y,t.y)&&equal(r.d,t.d)||horizontal&&equal(r.x,t.x)&&equal(r.w,t.w):vertical||horizontal;
      });
      b.replaceChildren(...candidates.map(item=>option(...item)));
      if(!candidates.length) b.append(option('','Нет совместимой общей стены'));
      if(size) size.value=candidates.length?(equal(r.x,p.rooms[b.value].x)?r.d:r.w).toFixed(3):'';
    };
    a.onchange=neighbor; b.onchange=()=>{if(size) size.value=(Math.abs(p.rooms[a.value].x-p.rooms[b.value].x)<1e-6?p.rooms[a.value].d:p.rooms[a.value].w).toFixed(3);};
    neighbor();
  }
}
function show(nextView){
  view=nextView;
  for(const [name,id] of Object.entries(modes)) el(id).setAttribute('aria-pressed',String(name===view));
  el('plan').hidden=view!=='plan'; el('scene').hidden=view!=='scene';
  if(view==='plan'){
    frame?.remove(); frame=null;
    return;
  }
  if(frame) return;
  frame=document.createElement('iframe');
  frame.title='Трёхмерный эскиз активной версии';
  frame.src=current.preview.url+'?'+new URLSearchParams({
    hash:current.preview.geometryHash,revision:current.preview.revisionId,previewVersion:current.preview.assetVersion,
  });
  el('scene-state').textContent='Собираем 3D-эскиз текущей версии…';
  el('viewer').replaceChildren(frame);
}
function setActive(snapshot){
  const {revision,preview}=snapshot;
  if(snapshot.head!==revision.id||revision.id!==revision.plan2d.revisionId||revision.id!==revision.budget.revisionId||
      revision.id!==preview.revisionId||revision.geometryHash!==revision.houseSpec.hash||
      revision.geometryHash!==revision.plan2d.geometryHash||revision.geometryHash!==revision.budget.geometryHash||
      revision.geometryHash!==preview.geometryHash||revision.appearanceKey!==preview.appearanceKey) {
    throw new Error('План, смета и 3D принадлежат разным версиям проекта.');
  }
  current=snapshot;
  frame?.remove(); frame=null;
  plan(revision); budget(revision); parameters();
  el('version').textContent=`Версия ${revision.id.slice(0,8)} · ${presetNames[revision.appearance.preset]}`;
  el('offline').href=preview.url+'?download=1';
  el('offline').hidden=false;
  el('history').replaceChildren(...snapshot.history.map(({id,parent})=>option(id,parent?'Версия '+id.slice(0,8):'Исходный проект')));
  el('history').value=revision.id;
  el('restore').disabled=true;
  show(view);
}
async function mutate(action,data){
  const submit=el('edit').querySelector('[type=submit]');
  submit.disabled=true; el('restore').disabled=true; el('history').disabled=true;
  try{
    setActive(await request(`${api}/${current.id}/${action}`,{baseRevision:current.head,...data}));
    message(action==='edit'?'Новая версия сохранена.':'Версия восстановлена.');
  }catch(error){message(error.message,true);}
  finally{submit.disabled=false;el('history').disabled=false;el('restore').disabled=el('history').value===current.head;}
}
el('edit').addEventListener('submit',event=>{
  event.preventDefault();
  const params=Object.fromEntries([...new FormData(event.currentTarget)].map(([key,value])=>[key,key==='preset'?value:Number(value)]));
  void mutate('edit',{command:{schema:'irge.architecture-edit/1',type:el('operation').value,params}});
});
el('operation').onchange=parameters;
el('history').onchange=()=>{el('restore').disabled=el('history').value===current.head;};
el('restore').onclick=()=>void mutate('restore',{targetRevision:el('history').value});
for(const [mode,id] of Object.entries(modes)) el(id).onclick=()=>show(mode);
for(const button of document.querySelectorAll('[data-mode]')){
  button.onclick=()=>frame?.contentWindow.postMessage({type:'irge-view-mode',mode:button.dataset.mode},location.origin);
}
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==frame?.contentWindow||event.data?.type!=='irge-view-status') return;
  const {state,hash,revisionId,assetVersion}=event.data, expected=current.preview;
  if(state==='failed'){
    frame.hidden=true;
    el('scene-state').textContent='3D-эскиз не открылся. Вернитесь к плану и попробуйте снова.';
  }else if(state==='ready'){
    if(hash!==expected.geometryHash||revisionId!==expected.revisionId||assetVersion!==expected.assetVersion){
      frame.hidden=true;
      el('scene-state').textContent='Получена другая версия 3D. Сцена скрыта.';
    }else el('scene-state').textContent='3D-эскиз текущей версии открыт.';
  }
});
el('project').onchange=()=>location.assign('/?'+new URLSearchParams({project:el('project').value}));
(async()=>{
  const initial=await request(api);
  presets=initial.presets;
  const list=initial.projects, selected=list.find(p=>p.id===projectId)??list[0];
  if(!selected){message('В этом рабочем пространстве ещё нет импортированных HouseSpec.');return;}
  el('project').replaceChildren(...list.map(p=>option(p.id,p.name)));
  el('project').value=selected.id;
  setActive(await request(`${api}/${selected.id}`));
  el('editor').hidden=false;
})().catch(error=>message(error.message,true));
