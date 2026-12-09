'use strict';
window.IRGEOfferGallery=(()=>{
 const page=$('customerOffer'),title=$('offerTitle'),message=$('offerMessage'),progress=$('offerProgressBar');
 const preparation=$('offerPreparation'),stages=$('offerStages'),gallery=$('offerGallery'),cards=$('offerCards');
 const retry=$('offerRetry'),outcome=$('offerOutcome'),viewer=$('resultViewer'),viewerHome=viewer.parentElement,viewerNext=viewer.nextSibling;
 const statuses={
  available:'Готов к просмотру',queued:'В очереди',running:'Готовим дом','generation-failed':'Не удалось подготовить 3D','generation-error':'Уточняем состояние',
  unavailable:'3D временно недоступно',unsupported:'Доступен план',pending:'3D по запросу',missing:'3D пока недоступно'
 };
 const running={starting:'Начинаем работу',modeling:'Собираем дом',furnishing:'Обустраиваем интерьер',baking:'Настраиваем свет',
  exporting:'Готовим прогулку',verifying:'Проверяем детали'};
 const finished=new Set(['available','generation-failed','unavailable','unsupported','pending','missing']);
 const money=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:0});
 const nodes=new Map();
 const roles={exterior:'Фасад',interior:'Интерьер'};
 const sha=/^[a-f0-9]{64}$/;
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
 function checkedImages(entry){
  const preview=entry?.preview,hash=entry?.hash,version=entry?.assetVersion;
  if(entry?.state!=='available'||preview?.schema!=='irge.house-preview/1'||preview.status!=='ready'||
   !sha.test(hash??'')||!sha.test(version??'')||preview.geometryHash!==hash||preview.assetVersion!==version)return null;
  const {exterior,interior}=preview.images??{};
  if(Object.keys(preview.images??{}).length!==2||exterior?.sha256===interior?.sha256)return null;
  for(const [role,image] of Object.entries({exterior,interior})){
   if(!image||!sha.test(image.sha256??'')||image.mimeType!=='image/webp'||
    (window.IRGEHostedPilot?!window.IRGEHostedPilot.isPreview(entry,role,image):image.url!==`/api/house-previews/${hash}/${version}/${image.sha256}.webp`)||
    !Number.isSafeInteger(image.byteLength)||image.byteLength<1||image.byteLength>2*1024*1024||
    ![image.width,image.height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=2400))return null;
  }
  return {version,signature:`${hash}/${version}/${exterior.sha256}/${interior.sha256}`,exterior,interior};
 }
 function clearImages(node){
  node.controller?.abort();
  for(const slot of Object.values(node.images??{}))if(slot.src)URL.revokeObjectURL(slot.src);
  node.images={};node.manifest=null;node.controller=null;
 }
 async function readPreview(response,length){
  const bytes=new Uint8Array(length),reader=response.body?.getReader();
  if(!reader)throw Error('Preview stream unavailable');
  let offset=0;
  try{
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    if(offset+value.byteLength>length){await reader.cancel();throw Error('Preview length');}
    bytes.set(value,offset);offset+=value.byteLength;
   }
  }finally{reader.releaseLock();}
  if(offset!==length)throw Error('Preview length');
  return bytes;
 }
 async function fetchImage(node,role,slot){
  const image=node.manifest[role],signal=node.controller.signal;
  let src;
  try{
   const response=await fetch(image.url,{signal,redirect:'error'});
   if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='image/webp')throw Error('Preview response');
   const declared=response.headers.get('content-length');
   if(declared!==null&&Number(declared)!==image.byteLength)throw Error('Preview length');
   const bytes=await readPreview(response,image.byteLength);
   const digest=await crypto.subtle.digest('SHA-256',bytes);
   if(Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('')!==image.sha256)throw Error('Preview digest');
   if(signal.aborted)return;
   src=URL.createObjectURL(new Blob([bytes],{type:image.mimeType}));
   const check=new Image();check.src=src;await check.decode();
   if(signal.aborted||node.images[role]!==slot)return;
   if(check.naturalWidth!==image.width||check.naturalHeight!==image.height)throw Error('Preview dimensions');
   slot.src=src;src=null;
  }catch{if(!signal.aborted)slot.failed=true;}
  finally{if(src)URL.revokeObjectURL(src);}
  if(!signal.aborted&&node.images[role]===slot){
   showMedia(node);
   document.dispatchEvent(new Event('irge:offer-image'));
  }
 }
 function imageFor(node,mode){
  if(!node?.manifest||!Object.hasOwn(roles,mode))return null;
  if(!node.images[mode]){
   const slot={src:null,failed:false};node.images[mode]=slot;fetchImage(node,mode,slot);
  }
  return node.images[mode];
 }
 function mediaLabel(node,mode,slot){
  if(mode==='plan')return 'Планировка';
  if(slot?.src)return roles[mode];
  if(slot?.failed||node.previewState==='unavailable')return 'Изображение недоступно';
  if(slot||node.previewState==='pending')return 'Загружаем изображение';
  return 'Изображение недоступно';
 }
 function showMedia(node){
  const mode=page.dataset.preview,slot=gallery.hidden?null:imageFor(node,mode);
  node.photo.hidden=!slot?.src;node.drawing.hidden=mode!=='plan';
  node.placeholder.hidden=mode==='plan'||!node.photo.hidden;
  node.placeholder.textContent=mediaLabel(node,mode,slot);
  if(!node.photo.hidden){
   if(node.photo.getAttribute('src')!==slot.src)node.photo.src=slot.src;
   node.photo.alt=`${roles[mode]} · ${node.label}`;
   node.photo.dataset.version=node.manifest.version;
  }else{node.photo.removeAttribute('src');delete node.photo.dataset.version;}
  node.caption.hidden=mode==='plan'||node.photo.hidden;
  node.caption.textContent=roles[mode]??'';
 }
 function place(){
  page.hidden=false;document.documentElement.dataset.offerPreview='true';
  if(viewer.dataset.workspaceScene==='true')document.dispatchEvent(new Event('irge:workspace-plan'));
  if(viewer.parentElement!==$('offerViewerMount'))$('offerViewerMount').append(viewer);
  viewer.hidden=false;$('closeScene').textContent='К вариантам';
 }
 function erase(){nodes.forEach(clearImages);nodes.clear();cards.replaceChildren();stages.replaceChildren();}
 function loading(project){
  place();erase();offer=null;brief=project;title.textContent='Подбираем дома';
  const ui=globalThis.IRGELocale;
  $('offerBrief').textContent=[displayArea(project.area),ui?.t('спален '+project.bed,project.bed+(project.bed===1?' bedroom':' bedrooms'),project.bed+' жатын бөлме')??'спален '+project.bed,
   ui?.t('санузлов '+project.bath,project.bath+(project.bath===1?' bathroom':' bathrooms'),project.bath+' жуыну бөлмесі')??'санузлов '+project.bath].join(' · ');
  $('offerCompetitionNote').hidden=true;
  preparation.hidden=false;stages.hidden=false;gallery.hidden=true;retry.hidden=true;outcome.hidden=true;$('offerPreviewCount').hidden=true;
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
 function renderCard(row,index){
  const plan=row.plan, label='Вариант '+(index+1), card=make('article','offer-card');
  card.dataset.offerIndex=String(index);
  const heading=make('h2','offer-card-title',label);heading.tabIndex=-1;
  const caption=make('span','offer-media-caption');
  const media=make('div','offer-card-media');
  const photo=make('img','offer-photo');photo.hidden=true;photo.alt='';photo.decoding='async';
  const drawing=make('div','offer-plan');drawing.hidden=true;drawing.innerHTML=svg(plan,false,true);
  const placeholder=make('p','offer-image-placeholder','Загружаем изображение');
  media.append(drawing,photo,placeholder,caption);
  const status=make('span','offer-card-status');
  status.textContent='Проверяем готовность';
  const body=make('div','offer-card-body');
  const facts=make('p','offer-card-facts',displayArea(plan.area)+' · '+displayDimensions(plan.width,plan.depth));
  const ui=globalThis.IRGELocale,currency=brief.rateCurrency??'KZT';
  const cost=!ui||ui.currency===currency?IRGEBudget.areaEstimate(brief.rate,plan,currency):null;
  const rateLabel=ui?.t('по вашей ставке','using your rate','сіздің ставкаңыз бойынша')??'по вашей ставке';
  const costLabel=make('p','offer-card-cost',cost===null?'':'≈ '+(ui?.money(cost,currency)??money.format(cost)+' ₸')+' '+rateLabel);
  if(cost!==null&&brief.rateRegion)costLabel.append(' · '+brief.rateRegion);
  if(cost!==null&&brief.budget){
   const over=cost>brief.budget;costLabel.dataset.over=String(over);
   costLabel.append(' · '+(over?(ui?.t('выше лимита','over budget','бюджеттен жоғары')??'выше лимита'):(ui?.t('в пределах лимита','within budget','бюджет аясында')??'в пределах лимита')));
  }
  const actions=make('div','offer-card-actions');
  const explore=button('offer-explore','Открыть 3D',()=>choosePreview(index),`Открыть 3D · ${label}`);
  const approve=button('offer-approve','Выбрать этот дом',()=>document.dispatchEvent(new CustomEvent('irge:offer-confirm',{detail:index})),`Выбрать этот дом · ${label}`);
  actions.append(explore,approve);body.append(heading,status);
  if(brief.competitionReused&&window.IRGECompetitionArchitecture?.geometryHash===row.generation?.geometryHash){
   body.append(make('p','offer-card-facts','Архитектурный вариант · дерево и известняк'));
  }
  body.append(facts,costLabel,actions);card.append(media,body);
  const item=make('li','offer-stage');
  const stepName=make('strong',null,label),stepState=make('span',null,'Проверяем готовность');
  item.append(stepName,stepState);stages.append(item);
  nodes.set(row.id,{status,caption,photo,drawing,placeholder,item,stepState,heading,label,explore,approve,images:{}});
  return card;
 }
 function openGallery(focus){
  if(!offer||!gallery.hidden)return;
  gallery.hidden=false;preparation.hidden=true;page.dataset.phase='gallery';
  title.textContent='Ваши варианты дома';
  nodes.forEach(showMedia);
  if(focus||document.activeElement===document.body)title.focus({preventScroll:true});
 }
 function update(entries){
  if(!offer||page.hidden)return;
  let ready=0,settled=0,previewReady=0,previewPending=0;
  nodes.forEach((node,id)=>{
   const entry=entries?.get(id),job=entry?.job;
   const state=entry&&job?.workerOnline===false&&['queued','running'].includes(entry.state)?'unavailable':entry?.state;
   const phase=state==='running'&&Object.hasOwn(running,job?.stage)?running[job.stage]:null;
   if(state==='available')ready++;
   if(finished.has(state))settled++;
   node.item.dataset.state=state??'checking';node.status.dataset.state=state??'checking';
   node.explore.disabled=['unsupported','unavailable'].includes(state);
   if(window.IRGEHostedPilot)node.explore.disabled=node.approve.disabled=state!=='available';
   node.explore.textContent=state==='pending'?'Запросить 3D':'Открыть 3D';
   node.explore.setAttribute('aria-label',node.explore.textContent+' · '+node.label);
   const manifest=checkedImages(entry);
   if(manifest?.signature!==node.manifest?.signature){
    clearImages(node);node.manifest=manifest;
    if(manifest)node.controller=new AbortController();
   }
   const pending=entry?.preview?.schema==='irge.house-preview/1'&&entry.preview.status==='pending'&&entry.preview.geometryHash===entry.hash&&
    entry.preview.assetVersion===(entry.assetVersion??null)&&(state==='available'||job?.workerOnline!==false);
   node.previewState=manifest?'ready':pending?'pending':entry?.preview?'unavailable':null;
   showMedia(node);
   if(manifest)previewReady++;
   if(pending)previewPending++;
   const text=phase||(state==='available'&&pending?'Готовим кадры':statuses[state])||'Проверяем готовность';
   if(node.stepState.textContent!==text)node.stepState.textContent=text;
   if(node.status.textContent!==text)node.status.textContent=text;
  });
  if(window.IRGEPremium?.usesProgress(offer)){document.dispatchEvent(new Event('irge:offer-image'));return;}
  progress.hidden=false;progress.max=nodes.size;progress.value=ready;stages.hidden=ready===nodes.size&&previewPending===0;
  announce(`Готово ${ready} из ${nodes.size} домов`);
  const previewCount=$('offerPreviewCount');
  previewCount.hidden=!previewReady&&!previewPending;
  previewCount.textContent=`Фасады и интерьеры готовы для ${previewReady} из ${nodes.size} домов`;
  if(settled===nodes.size&&previewPending===0){
   const detail=ready<nodes.size
    ?`3D доступно для ${ready} из ${nodes.size} вариантов. Все планировки можно открыть во вкладке «Планы».`
    :previewReady<nodes.size
     ?`У ${nodes.size-previewReady} из ${nodes.size} вариантов пока нет изображений. Их можно открыть в 3D или посмотреть на плане.`:'';
   outcome.hidden=nodes.size===5&&!detail;
   if(!outcome.hidden)outcome.textContent=[nodes.size<5?`По вашему запросу найдено ${nodes.size} из 5 вариантов.`:'',detail].filter(Boolean).join(' ');
   openGallery(false);
  }
  document.dispatchEvent(new Event('irge:offer-image'));
 }
 function present(match,project){
  loading(project);offer=match;
  $('offerCompetitionNote').hidden=!project.competitionReused;
  const rows=match.rows;
  cards.replaceChildren(...rows.map((row,index)=>renderCard({...row,plan:match.plans[index]},index)));
  const currency=project.rateCurrency??'KZT';
  const rate=!globalThis.IRGELocale||IRGELocale.currency===currency?project.rate??null:null;
  document.dispatchEvent(new CustomEvent('irge:offer-budget',{detail:{rate,currency}}));
  $('offerCompare').hidden=rows.length<2;
  page.dataset.phase='preparing';page.dataset.preview='exterior';
  $('offerViewModes').querySelectorAll('button').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.preview==='exterior')));
  title.textContent='Готовим ваши дома';
  if(!match.houseJobs?.length){
   update(new Map(rows.map(row=>[row.id,{state:'pending'}])));
  }else update(lastProgress?.key===match.key?lastProgress.entries:null);
 }
 function close(){
  page.hidden=true;offer=null;brief=null;erase();
  delete document.documentElement.dataset.offerPreview;
  if(viewer.parentElement!==viewerHome)viewerHome.insertBefore(viewer,viewerNext);
  $('closeScene').textContent='К проекту';
 }
 $('offerEdit').onclick=()=>document.dispatchEvent(new Event('irge:offer-edit'));
 $('offerCompare').onclick=()=>$('compareOpen').click();
 $('offerViewModes').onclick=event=>{
  const mode=event.target.closest('[data-preview]')?.dataset.preview;
  if(!mode)return;
  page.dataset.preview=mode;
  for(const node of $('offerViewModes').querySelectorAll('button'))node.setAttribute('aria-pressed',String(node.dataset.preview===mode));
  nodes.forEach(showMedia);
 };
 document.addEventListener('irge:offer-progress',event=>{
  lastProgress=event.detail;
  if(offer?.key===lastProgress.key)update(lastProgress.entries);
 });
 document.addEventListener('irge:offer-card',event=>nodes.get(offer?.rows[event.detail]?.id)?.heading.focus());
 function pair(index,mode){
  const node=nodes.get(offer?.rows[index]?.id);
  const slot=imageFor(node,mode);
  return {src:slot?.src??null,label:mediaLabel(node??{},mode,slot)};
 }
 function openReady(status){
  const outcome=$('offerOutcome');
  outcome.hidden=status.ready===status.total&&status.total===5;
  if(!outcome.hidden)outcome.textContent=`Полностью готовы ${status.ready} из ${status.total} вариантов. Для остальных подготовка ещё не завершена.`;
  openGallery(false);
 }
 return {loading,error,present,close,pair,openReady,mode:()=>page.dataset.preview};
})();
