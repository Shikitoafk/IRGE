'use strict';
(()=>{
 const id=x=>document.getElementById(x),form=id('budgetForm'),panel=id('costEstimate'),error=id('budgetError'),status=id('budgetStatus'),report=id('budgetReport');
 if(!form||!panel||!report)return;
 let storage;
 if(window.IRGEHostedPilot){
  const current=new Map();
  storage={getItem:key=>current.get(key),setItem:(key,value)=>current.set(key,value),removeItem:key=>current.delete(key)};
 }else try{storage=localStorage;}catch{}
 const B=IRGEBudget,keys=Object.keys(B.blank()),rateKeys=B.rateKeys;
 const L=globalThis.IRGELocale;
 const currency=L?.currency??'KZT';
 const localKey=key=>[key,projectId,currency==='KZT'?null:currency].filter(Boolean).join(':');
 let projectId=null,p=options[selected]||null,dirty=false,projectRate=null,rateCurrency='KZT',region='';
 if(currency==='USD'){
  id('budgetCeilingLabel').textContent=L.t('Лимит, USD','Budget limit, USD','Бюджет шегі, USD');
  id('budgetRateLegend').textContent=L.t('Местные ставки, USD за кв. фут дома','Local rates, USD per sq ft of building footprint','Жергілікті ставкалар, USD/шаршы фут');
  id('budgetRateHint').textContent=L.t('Введите местные ставки из одного предложения. Цены, налоги и разрешения зависят от региона.',
   'Enter your local contractor’s rates for the same region, scope, and footprint basis. This estimate includes only the rates you enter. Verify permits, taxes, utilities, and site work separately.');
 }
 const store={
  getItem:key=>storage?.getItem(localKey(key)),
  setItem:(key,value)=>storage.setItem(localKey(key),value),
  removeItem:key=>storage.removeItem(localKey(key))
 };
 let data=B.load(store);
 const number=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:1});
 const heightNumber=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:2});
 const money=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:0});
 const fmt=n=>L?.money(n,currency)??(money.format(n)+' ₸');
 const range=([a,b])=>fmt(Math.floor(a+1e-6))+' – '+fmt(Math.ceil(b-1e-6));
 const fill=()=>{for(const k of keys)form.elements.namedItem(k).value=data[k]??'';};
 const set=(k,s)=>{id(k).textContent=s;};
 const publish=()=>document.dispatchEvent(new CustomEvent('irge:budget-change',{detail:dirty?null:{...data,currency}}));
 const draw=()=>{
  const e=B.estimate(data,p,currency),q=e.q;
  const intakeEstimate=currency===rateCurrency?B.areaEstimate(projectRate,p,currency):null,intake=id('budgetIntakeEstimate');
  intake.hidden=intakeEstimate===null;
  if(!intake.hidden)intake.textContent=(L?.t('По вашей ставке из анкеты: около ','Estimate from your brief: about ','Сауалнамадағы бағалау: шамамен ')??'По вашей ставке из анкеты: около ')+fmt(intakeEstimate)+(region?' · '+region:'')+'.';
  id('budgetGeometry').hidden=!q;
  if(q){set('budgetFootprint',L?.area(q.footprint)??number.format(q.footprint)+' м²');set('budgetPerimeter',L?.length(q.perimeter)??number.format(q.perimeter)+' м');
   set('budgetFacade',(L?.area(q.grossFacade)??number.format(q.grossFacade)+' м²')+' · '+(L?.t('высота ','height ','биіктігі ')??'высота ')+
    (L?.length(q.height)??heightNumber.format(q.height)+' м')+(L?.t(', без вычета проёмов',', before subtracting openings',', ойықтарды шегермей')??', без вычета проёмов'));}
  const quote=e.status==='quoted'&&!dirty;report.hidden=!quote;
  id('budgetReference').hidden=currency==='USD'||dirty||!B.astanaReference(data);
  if(dirty){status.textContent='Есть несохранённые изменения. Нажмите «Рассчитать». Данные прошлого расчёта скрыты.';return;}
  if(e.status==='no-plan'){status.textContent='Сначала выберите план.';return;}
  if(!quote){const prompt=L?.t('Нет данных для оценки. Укажите город, состав работ, тип стен и все четыре ставки из предложения подрядчика. План всё равно доступен.','Enter your region, scope, wall system, and the four contractor rates for an estimate. The floor plan is still available.');
   status.textContent=(data.ceiling===null?'':(L?.t('Лимит ','Budget limit: ','Бюджет шегі: ')??'Лимит ')+fmt(data.ceiling)+'. ')+(prompt??'Нет данных для оценки. Укажите город, состав работ, тип стен и все четыре ставки из предложения подрядчика. План всё равно доступен.');return;}
  status.textContent=(L?.t('По вашим ставкам: ','Using your local rates: ','Сіздің ставкаларыңыз: ')??'По вашим ставкам: ')+[data.city,B.labels[data.scope],B.labels[data.material]].map((part,i)=>i?L?.translate(part)??part:part).join(' · ')+(L?.t('. Предварительная оценка.','. Preliminary estimate.','. Алдын ала есеп.')??'. Предварительная оценка.');
  set('budgetMaterialsTotal',range(e.materials));set('budgetLaborTotal',range(e.labor));set('budgetGrandTotal',range(e.total));
  const caps={within:'Диапазон укладывается в лимит по введённым статьям.',over:'Даже нижняя оценка выше лимита.',overlap:'Лимит внутри диапазона. Итог может оказаться выше.', 'no-ceiling':'Лимит не задан.'};
  set('budgetCeilingResult',(e.ceiling===null?'':(L?.t('Лимит ','Budget limit: ','Бюджет шегі: ')??'Лимит ')+fmt(e.ceiling)+'. ')+(L?.translate(caps[e.within])??caps[e.within]));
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
  projectRate=rate??null;rateCurrency=e.detail.rateCurrency??'KZT';region=e.detail.rateRegion??'';
  if(projectId===(workspaceId||null)){draw();return;}
  projectId=workspaceId||null;
  let existing;try{existing=store.getItem(B.key);}catch{}
  data=B.load(store);dirty=false;delete form.dataset.contextEdited;
  if(!existing&&legacy&&currency==='KZT'){data=B.load(storage);B.save(store,data);}
  else if(!existing&&currency===rateCurrency&&(budget||region)){data.ceiling=budget??null;data.city=region;B.save(store,data);}
  fill();draw();publish();
 });
 fill();draw();publish();
})();
