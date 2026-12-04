'use strict';
(()=>{
 const id=x=>document.getElementById(x),form=id('budgetForm'),panel=id('costEstimate'),error=id('budgetError'),status=id('budgetStatus'),report=id('budgetReport');
 if(!form||!panel||!report)return;
 let storage;try{storage=localStorage;}catch{}
 const B=IRGEBudget,keys=Object.keys(B.blank()),rateKeys=B.rateKeys;
 let projectId=null,p=options[selected]||null,dirty=false,projectRate=null;
 const store={
  getItem:key=>storage?.getItem(projectId?key+':'+projectId:key),
  setItem:(key,value)=>storage.setItem(projectId?key+':'+projectId:key,value),
  removeItem:key=>storage.removeItem(projectId?key+':'+projectId:key)
 };
 let data=B.load(store);
 const number=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:1});
 const heightNumber=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:2});
 const money=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:0});
 const fmt=n=>money.format(n)+' ₸';
 const range=([a,b])=>fmt(Math.floor(a+1e-6))+' – '+fmt(Math.ceil(b-1e-6));
 const fill=()=>{for(const k of keys)form.elements.namedItem(k).value=data[k]??'';};
 const set=(k,s)=>{id(k).textContent=s;};
 const publish=()=>document.dispatchEvent(new CustomEvent('irge:budget-change',{detail:dirty?null:{...data}}));
 const draw=()=>{
  const e=B.estimate(data,p),q=e.q;
  const intakeEstimate=B.areaEstimate(projectRate,p),intake=id('budgetIntakeEstimate');
  intake.hidden=intakeEstimate===null;
  if(!intake.hidden)intake.textContent='По вашей ставке из анкеты: около '+fmt(intakeEstimate)+'.';
  id('budgetGeometry').hidden=!q;
  if(q){set('budgetFootprint',number.format(q.footprint)+' м²');set('budgetPerimeter',number.format(q.perimeter)+' м');
   set('budgetFacade',number.format(q.grossFacade)+' м² · высота '+heightNumber.format(q.height)+' м, без вычета проёмов');}
  const quote=e.status==='quoted'&&!dirty;report.hidden=!quote;
  id('budgetReference').hidden=dirty||!B.astanaReference(data);
  if(dirty){status.textContent='Есть несохранённые изменения. Нажмите «Рассчитать». Данные прошлого расчёта скрыты.';return;}
  if(e.status==='no-plan'){status.textContent='Сначала выберите план.';return;}
  if(!quote){status.textContent=(data.ceiling===null?'':'Лимит '+fmt(data.ceiling)+'. ')+'Нет данных для оценки. Укажите город, состав работ, тип стен и все четыре ставки из предложения подрядчика. План всё равно доступен.';return;}
  status.textContent='По вашим ставкам: '+data.city+' · '+B.labels[data.scope]+' · '+B.labels[data.material]+'. Не рыночная оценка и не смета.';
  set('budgetMaterialsTotal',range(e.materials));set('budgetLaborTotal',range(e.labor));set('budgetGrandTotal',range(e.total));
  const caps={within:'Диапазон укладывается в лимит по введённым статьям.',over:'Даже нижняя оценка выше лимита.',overlap:'Лимит внутри диапазона. Итог может оказаться выше.', 'no-ceiling':'Лимит не задан.'};
  set('budgetCeilingResult',(e.ceiling===null?'':'Лимит '+fmt(e.ceiling)+'. ')+caps[e.within]);
 };
 form.addEventListener('input',e=>{
  if(['city','scope','material'].includes(e.target.name)&&rateKeys.some(k=>data[k]!==null)){
   // A quote belongs to the city, scope and material entered with it.
   if(e.target.value!==data[e.target.name]&&!form.dataset.contextEdited){for(const k of rateKeys)form.elements.namedItem(k).value='';form.dataset.contextEdited='true';}
  }
  dirty=true;error.textContent='';draw();publish();
 });
 form.addEventListener('submit',ev=>{
  ev.preventDefault();error.textContent='';
  try{const raw=Object.fromEntries(keys.map(k=>[k,form.elements.namedItem(k).value]));data=B.normalize(raw);const persisted=B.save(store,data);
   dirty=false;delete form.dataset.contextEdited;fill();draw();publish();if(!persisted)error.textContent='Расчёт доступен, но браузер не разрешил его сохранить.';}
  catch(e){dirty=true;draw();publish();error.textContent=e.message;}
 });
 id('budgetClear').addEventListener('click',()=>{data=B.blank();const cleared=projectId?B.save(store,data):B.clear(store);dirty=false;delete form.dataset.contextEdited;fill();draw();publish();error.textContent=cleared?'':'Очистили форму, но браузер не подтвердил удаление сохранённой копии.';});
 document.addEventListener('irge:plan-rendered',e=>{p=e.detail;draw();});
 document.addEventListener('irge:project-context',e=>{
  const {workspaceId,budget,legacy,rate}=e.detail;
  projectRate=rate??null;
  if(projectId===(workspaceId||null)){draw();return;}
  projectId=workspaceId||null;
  let existing;try{existing=store.getItem(B.key);}catch{}
  data=B.load(store);dirty=false;delete form.dataset.contextEdited;
  if(!existing&&legacy){data=B.load(storage);B.save(store,data);}
  else if(!existing&&budget){data.ceiling=budget;B.save(store,data);}
  fill();draw();publish();
 });
 fill();draw();publish();
})();
