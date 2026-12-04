'use strict';
window.IRGEOfferGallery=(()=>{
 const page=$('customerOffer'),title=$('offerTitle'),message=$('offerMessage'),progress=$('offerProgressBar');
 const preparation=$('offerPreparation'),stages=$('offerStages'),gallery=$('offerGallery'),cards=$('offerCards');
 const browse=$('offerBrowse'),retry=$('offerRetry'),viewer=$('resultViewer'),viewerHome=viewer.parentElement,viewerNext=viewer.nextSibling;
 const statuses={
  available:'3D готово',queued:'В очереди',running:'Готовим 3D','generation-failed':'Сбой генерации','generation-error':'Проверяем статус',
  unavailable:'Сервис 3D недоступен',unsupported:'Детальный 3D недоступен',pending:'3D по запросу',missing:'Файлы 3D недоступны'
 };
 const running={starting:'Подготовка сцены',modeling:'Архитектурная модель',furnishing:'Меблировка',baking:'Расчёт освещения',
  exporting:'Экспорт модели',verifying:'Проверка модели'};
 const finished=new Set(['available','generation-failed','unavailable','unsupported','pending','missing']);
 const money=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:0});
 const nodes=new Map(),previews=new WeakMap();
 const resize=typeof ResizeObserver==='function'?new ResizeObserver(entries=>entries.forEach(entry=>paint(entry.target))):null;
 let offer=null,brief=null,lastProgress=null;
 function make(tag,classes,text){
  const node=document.createElement(tag);
  if(classes)node.className=classes;
  if(text)node.textContent=text;
  return node;
 }
 function button(classes,text,action,label){
  const node=make('button',classes,text);node.type='button';node.onclick=action;
  if(label)node.setAttribute('aria-label',label);
  return node;
 }
 function announce(text){if(message.textContent!==text)message.textContent=text;}
 function paint(canvas){
  const preview=previews.get(canvas);
  if(preview)draw(preview.plan,canvas,{x:.5,y:.53,angle:-2.39,tilt:.44,scale:1.03,referenceDiagonal:preview.diagonal,referenceHeight:preview.height});
 }
 function place(){
  page.hidden=false;document.documentElement.dataset.offerPreview='true';
  if(viewer.parentElement!==$('offerViewerMount'))$('offerViewerMount').append(viewer);
  viewer.hidden=false;$('closeScene').textContent='К вариантам';
 }
 function erase(){resize?.disconnect();nodes.clear();cards.replaceChildren();stages.replaceChildren();}
 function loading(project){
  place();erase();offer=null;brief=project;title.textContent='Подбираем дома';
  $('offerBrief').textContent=`${fmt(project.area)} м² · спален ${project.bed} · санузлов ${project.bath}`;
  preparation.hidden=false;stages.hidden=false;gallery.hidden=true;retry.hidden=true;browse.hidden=true;
  progress.hidden=false;progress.removeAttribute('value');announce('Подбираем планировки по параметрам вашего дома.');
  page.dataset.phase='matching';title.focus({preventScroll:true});window.scrollTo(0,0);
 }
 function error(text,retryAction){
  title.textContent='Подбор домов';page.dataset.phase='error';announce(text);progress.hidden=true;
  retry.hidden=!retryAction;retry.onclick=retryAction??null;
  message.focus?.();
 }
 function choosePreview(index){
  if(!offer?.plans[index])return;
  choose(index);$('to3d').click();
 }
 function renderCard(row,index,max){
  const plan=row.plan, label='Вариант '+(index+1), card=make('article','offer-card');
  card.dataset.offerIndex=String(index);
  const heading=make('h2','offer-card-title',label);heading.tabIndex=-1;
  const caption=make('span','offer-media-caption','Эскиз фасада');
  const media=make('div','offer-card-media');
  const canvas=make('canvas','offer-exterior');canvas.setAttribute('aria-hidden','true');
  previews.set(canvas,{plan,diagonal:max.diagonal,height:max.height});resize?.observe(canvas);
  const drawing=make('div','offer-plan');drawing.innerHTML=svg(plan,false,true);
  media.append(canvas,drawing,caption);
  const status=make('span','offer-card-status');
  status.textContent='Проверяем готовность';
  const body=make('div','offer-card-body');
  const facts=make('p','offer-card-facts',`${fmt(plan.area)} м² · ${fmt(plan.width)} × ${fmt(plan.depth)} м`);
  const cost=IRGEBudget.areaEstimate(brief.rate,plan);
  const costLabel=make('p','offer-card-cost',cost===null?'Оценка по ставке не задана':`≈ ${money.format(cost)} ₸ по вашей ставке`);
  if(cost!==null&&brief.budget){costLabel.dataset.over=String(cost>brief.budget);costLabel.textContent+=' · '+(cost>brief.budget?'выше лимита':'в пределах лимита');}
  const actions=make('div','offer-card-actions');
  const explore=button('offer-explore','Открыть 3D',()=>choosePreview(index),`Открыть 3D · ${label}`);
  const approve=button('offer-approve','Выбрать этот дом',()=>document.dispatchEvent(new CustomEvent('irge:offer-confirm',{detail:index})),`Выбрать этот дом · ${label}`);
  actions.append(explore,approve);body.append(heading,status,facts,costLabel,actions);card.append(media,body);
  const item=make('li','offer-stage');
  const stepName=make('strong',null,label),stepState=make('span',null,'Проверяем готовность');
  item.append(stepName,stepState);stages.append(item);
  nodes.set(row.id,{status,caption,canvas,item,stepState,heading});
  return card;
 }
 function openGallery(focus){
  if(!offer||!gallery.hidden)return;
  const moveFocus=focus||document.activeElement===browse;
  gallery.hidden=false;browse.hidden=true;page.dataset.phase='gallery';
  title.textContent='Сравните ваши дома';
  requestAnimationFrame(()=>nodes.forEach(entry=>paint(entry.canvas)));
  if(moveFocus)title.focus({preventScroll:true});
 }
 function update(entries){
  if(!offer||page.hidden)return;
  let ready=0,settled=0;
  nodes.forEach((node,id)=>{
   const entry=entries?.get(id),job=entry?.job;
   const state=entry&&job?.workerOnline===false&&['queued','running'].includes(entry.state)?'unavailable':entry?.state;
   const phase=state==='running'&&Object.hasOwn(running,job?.stage)?running[job.stage]:null;
   if(state==='available')ready++;
   if(finished.has(state))settled++;
   node.item.dataset.state=state??'checking';node.status.dataset.state=state??'checking';
   const text=phase||statuses[state]||'Проверяем готовность';
   if(node.stepState.textContent!==text)node.stepState.textContent=text;
   if(node.status.textContent!==text)node.status.textContent=text;
  });
  progress.hidden=false;progress.max=nodes.size;progress.value=ready;stages.hidden=ready===nodes.size;
  announce(`Готово ${ready} из ${nodes.size} 3D-моделей`+(settled===nodes.size&&ready<nodes.size?'. Остальные варианты можно изучить по планам.':'.'));
  if(settled===nodes.size)openGallery(false);
 }
 function present(match,project,immediate=false){
  loading(project);offer=match;
  const rows=match.rows;
  const max={diagonal:Math.max(...match.plans.map(p=>Math.hypot(p.width,p.depth))),height:Math.max(...match.plans.map(p=>p.height))};
  cards.replaceChildren(...rows.map((row,index)=>renderCard({...row,plan:match.plans[index]},index,max)));
  document.dispatchEvent(new CustomEvent('irge:offer-budget',{detail:project.rate??null}));
  $('offerCompare').hidden=rows.length<2;
  page.dataset.phase='preparing';page.dataset.preview='exterior';
  $('offerViewModes').querySelectorAll('button').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.preview==='exterior')));
  title.textContent='Готовим ваши дома';browse.hidden=false;
  if(!match.houseJobs?.length){
   update(new Map(rows.map(row=>[row.id,{state:'pending'}])));
  }else update(lastProgress?.key===match.key?lastProgress.entries:null);
  if(immediate)openGallery(false);
 }
 function close(){
  page.hidden=true;offer=null;brief=null;erase();
  delete document.documentElement.dataset.offerPreview;
  if(viewer.parentElement!==viewerHome)viewerHome.insertBefore(viewer,viewerNext);
  $('closeScene').textContent='К проекту';
 }
 browse.onclick=()=>openGallery(true);
 $('offerEdit').onclick=()=>document.dispatchEvent(new Event('irge:offer-edit'));
 $('offerCompare').onclick=()=>$('compareOpen').click();
 $('offerViewModes').onclick=event=>{
  const mode=event.target.closest('[data-preview]')?.dataset.preview;
  if(!mode)return;
  page.dataset.preview=mode;
  for(const node of $('offerViewModes').querySelectorAll('button'))node.setAttribute('aria-pressed',String(node.dataset.preview===mode));
  nodes.forEach(entry=>{entry.caption.textContent=mode==='plan'?'Планировка':'Эскиз фасада';});
  if(mode==='exterior')requestAnimationFrame(()=>nodes.forEach(entry=>paint(entry.canvas)));
 };
 document.addEventListener('irge:offer-progress',event=>{
  lastProgress=event.detail;
  if(offer?.key===lastProgress.key)update(lastProgress.entries);
 });
 document.addEventListener('irge:offer-card',event=>nodes.get(offer?.rows[event.detail]?.id)?.heading.focus());
 return {loading,error,present,close};
})();
