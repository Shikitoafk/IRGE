'use strict';
(()=>{
 const e=id=>document.getElementById(id), form=e('chatForm'),input=e('chatInput'),log=e('messages'),chips=e('choices'),home=e('welcome'),studio=e('workspace'),result=e('drawing'),storage='shanyraq-brief-v1';
 const entry=e('frontDoor'),recovery=e('planRecovery'),empty=e('emptyPlan');
 let project={},history=[],acceptedRows=[],active=false,preview=false,cataloguePreview=false,revising=false;
 let awaitingChoice=false,acceptedMatch=null,stagedPhoto=null;
 const params=new URLSearchParams(location.search);
 const display=window.IRGELocale;
 const pilot=window.IRGEHostedPilot;
 const customerJourney=/^https?:$/.test(location.protocol)&&params.get('pitch')!=='1'&&document.body.dataset.pitchStart!=='true';
 const demo=window.IRGECompetitionBrief;
 const competition=customerJourney&&demo?params.get('competition'):null;
 const rehearsal=competition==='rehearsal',prepared=competition==='1';
 const competitionMode=rehearsal||prepared;
 const premium=window.IRGEPremium;
 const demoOnly=Boolean(premium&&demo&&!competitionMode);
 const storageKey=key=>competitionMode?key+':competition':key;
 const draftKey=storageKey('irge-offer-draft-v1'),visitKey='irge-customer-visited-v1';
 document.body.dataset.competition=String(competitionMode);
 e('rehearsalNote').hidden=!rehearsal;
 e('demoOnlyNote').hidden=!demoOnly;
 e('demoOnlyRehearsal').hidden=!demoOnly;
 if(demoOnly)e('projectIntake').querySelector('button[type=submit]').disabled=true;
 if(premium&&demo){
  e('offerEdit').hidden=true;
  e('resetProject').hidden=true;
 }
 if(rehearsal)home.setAttribute('aria-describedby','introHint rehearsalNote');
 e('preparedOfferLink').hidden=!customerJourney||!demo||competitionMode;
 function stored(key){try{return localStorage.getItem(key);}catch{return null;}}
 function store(key,value){try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}catch{}}
 function readProject(key){
  if(pilot)return null;
  try{
   const brief=JSON.parse(stored(key)||'null');
   return !competitionMode&&demo&&brief?.requestId===demo.requestId?null:brief;
  }catch{return null;}
 }
 const safe={read:()=>readProject(storageKey(storage)),write:o=>{if(!pilot)store(storageKey(storage),JSON.stringify(o));}};
 function bubble(who,txt){history.push({who,txt});const p=document.createElement('p');p.className='bubble '+who;p.textContent=txt;log.append(p);log.scrollTop=log.scrollHeight;}
 function setStudy(show){entry.hidden=true;studio.hidden=false;delete studio.dataset.filmHouse;e('filmOpen').hidden=true;active=show;
  e('backToOffer').hidden=!(show&&project.customerFlow);
  if(show){studio.dataset.sample='false';e('assistantTitle').textContent='Ваш дом';e('drawingKind').textContent='Ваш эскиз';e('assistantTitle').focus({preventScroll:true});}else stopReveal();window.scrollTo(0,0);}
 function showExample(){
  entry.hidden=true;studio.hidden=false;result.inert=false;
  delete studio.dataset.filmHouse;
  active=false;preview=false;project={};history=[];log.replaceChildren();
  studio.dataset.sample='true';e('assistantTitle').textContent='Студия планировки';e('drawingKind').textContent='Пример эскиза';
  e('briefStatus').textContent='Пример · один этаж, 120 м²';e('chatProgress').textContent='Пример';
  bubble('assistant','Расскажи, каким ты видишь свой дом. Начнём с площади и комнат, а потом посмотрим план в 3D.');
  bubble('user','Одноэтажный дом, 120 м², три спальни.');
  bubble('assistant','Вот пример. Модель можно покрутить. Для своего плана начни новый проект.');
  chips.replaceChildren();const b=document.createElement('button');b.type='button';b.textContent='Создать свой план';b.onclick=()=>openIntake(true);chips.append(b);
  e('area').value=120;e('bed').value=3;e('bath').value=2;e('utility').checked=true;
  result.hidden=false;e('emptyPlan').hidden=true;yaw=-2.38;elevation=.67;zoom=1;
  selectMode('3d');regenerate();
 }
 function openIntake(reset=false){
  if(reset)document.dispatchEvent(new Event('shanyraq:reset'));
  const hasPlan=!studio.hidden&&(active||studio.dataset.filmHouse==='true');
  e('introSkip').textContent=hasPlan?'Вернуться к плану':customerJourney?'На главную':'Посмотреть пример';
  e('introClose').setAttribute('aria-label',hasPlan?'Закрыть опрос и вернуться к плану':'Закрыть опрос');
  stopReveal();if(!home.open)home.showModal();e('introQuestion').focus({preventScroll:true});
 }
 function closeIntake(){if(home.open)home.close();const target=!e('customerOffer').hidden?e('offerEdit'):studio.hidden?e('guidedBrief'):e('resetProject');target.focus({preventScroll:true});}
 e('introClose').onclick=closeIntake;
 e('introSkip').onclick=()=>{if(studio.hidden&&!customerJourney)showExample();closeIntake();};
 e('guidedBrief').onclick=()=>{revising=false;openIntake(true);};
 e('writtenBrief').onclick=()=>{e('guidedBrief').click();e('describeOpen').click();};
 home.addEventListener('cancel',ev=>{ev.preventDefault();closeIntake();});
 function setChips(labels){chips.replaceChildren(...labels.map(s=>{const b=document.createElement('button');b.type='button';b.textContent=s;b.onclick=()=>receive(s);return b;}));}
 function tags(){const a=[];if(valid('family',project.family))a.push(project.family+' чел.');if(valid('area',project.area))a.push(display?.area(project.area)??project.area+' м²');if(valid('bed',project.bed))a.push('Спальни: '+project.bed);if(valid('bath',project.bath))a.push('Санузлы: '+project.bath);if(valid('utility',project.utility))a.push(project.utility?'с котельной':'без котельной');e('briefStatus').textContent=a.length?'Запрос · '+a.join(' · '):'Параметры появятся здесь';}
 const snapshot=()=>({...project,variant:selected,transcript:history.slice(-15)});
 const persist=()=>{if(!cataloguePreview&&!awaitingChoice)safe.write(snapshot());};
 function dispatchProject(name,detail){
  if(typeof CustomEvent!=='function')return;
  const current=project;
  const send=()=>{if(project===current)document.dispatchEvent(new CustomEvent(name,{detail}));};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',send,{once:true});
  else send();
 }
 function rememberVersion(){
  const id=acceptedRows[selected]?.id;
  if(id)project.planId=id;else delete project.planId;
  persist();
  if(!cataloguePreview)dispatchProject('irge:project-version',snapshot());
 }
 document.addEventListener('irge:variant-selected',()=>{
  if(pilot)return;
  if(!active||!preview||result.inert||awaitingChoice)return;
  if(project.planId&&!acceptedRows.some(row=>row.id===project.planId)){
   empty.hidden=true;studio.dataset.recovery='false';
  }
  rememberVersion();
 });
 let latestRequest=0;
 function setRecovery(message,label='',action=null){
  empty.hidden=false;
  empty.dataset.compact=String(!result.hidden);
  e('planMessage').textContent=message;
  recovery.textContent=label;
  recovery.hidden=!action;
  recovery.onclick=action;
  studio.dataset.recovery=String(Boolean(action));
 }
 function reviseBrief(){
  openIntake(true);
  revising=true;
  e('describeOpen').click();
  const source=display?.lang==='en'?[
   project.family&&(project.family+(project.family===1?' person':' people')),display.area(project.area),
   project.bed+(project.bed===1?' bedroom':' bedrooms'),project.bath+(project.bath===1?' bathroom':' bathrooms'),
   project.utility?'a mechanical room':'no mechanical room'
  ]:[project.family&&project.family+' человек',project.area+' м²',project.bed===5?'5 спален':project.bed+' спальни',project.bath+' санузла',project.utility?'с котельной':'без котельной'];
  e('houseDescription').value=source.filter(Boolean).join(', ');
  e('intakeWidth').value=project.width?(display?.lengthInput(project.width,display.imperial)??project.width):'';
  e('intakeDepth').value=project.depth?(display?.lengthInput(project.depth,display.imperial)??project.depth):'';
  if(e('intakeRotate'))e('intakeRotate').checked=Boolean(project.allowRotation);
  e('intakeWishes').value=project.wishes??'';
  e('intakeOrientation').value=project.orientation??'';
  const sameCurrency=(project.rateCurrency??'KZT')===(display?.currency??'KZT');
  e('intakeBudget').value=sameCurrency?(project.budget??''):'';
  e('intakeRate').value=sameCurrency?(project.rate??''):'';
  e('intakeRegion').value=sameCurrency?(project.rateRegion??''):'';
  if(project.width||project.depth||project.orientation||project.budget)e('intakeLimits').open=true;
 }
 function matchFailure(message, retry){
  if(awaitingChoice){IRGEOfferGallery.error(message,retry);return;}
  e('chatProgress').textContent=retry?'Подбор временно недоступен':'Проверьте параметры';
  bubble('assistant',message);
  const b=document.createElement('button');
  b.type='button';b.textContent=retry?'Повторить подбор':'Уточнить параметры';b.onclick=retry||reviseBrief;
  chips.replaceChildren(b);
  setRecovery(message,b.textContent,b.onclick);
  recovery.focus({preventScroll:true});
 }
 const requestToken=()=>globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
 function showResult(announce=true,animate=false,preferred=preview?selected:0){
  if(customerJourney&&active&&project.customerFlow&&!project.planId){awaitingChoice=true;studio.hidden=true;}
  project.requestId ||= requestToken();
  const serial=++latestRequest,q={...project};
  e('area').value=q.area;e('bed').value=q.bed;e('bath').value=q.bath;e('utility').checked=q.utility;
  const settings={width:q.width,depth:q.depth,allowRotation:q.allowRotation};
  if(!preview)result.hidden=true;
  result.inert=true;
  if(awaitingChoice){if(!pilot)store(draftKey,JSON.stringify(q));IRGEOfferGallery.loading(q);}
  else setRecovery(preview?'Подбираем новый вариант. Ниже предыдущий план.':'Подбираем планировки.');
  const finish=(match)=>{
   if(serial!==latestRequest)return;
   if(pilot&&match.pilotOffer){
    const serverProject=pilot.projectFrom(match.pilotOffer,project);
    Object.assign(project,serverProject);
    pilot.address(match.key);
    if(!project.planId){awaitingChoice=true;studio.hidden=true;}
   }
   const rows=match.rows||[];
   const chosenId=pilot?project.planId:q.planId;
   const savedIndex=chosenId?rows.findIndex(row=>row.id===chosenId):-1;
   if(customerJourney&&q.customerFlow&&q.planId&&savedIndex<0&&match.plans?.length){awaitingChoice=true;studio.hidden=true;}
   if(awaitingChoice){
    if(!match.plans?.length){IRGEOfferGallery.error('Подходящих домов пока нет. Измените параметры участка или дома.');return;}
    project.competitionReused=Boolean(competitionMode&&q.requestId===demo.requestId&&match.reused);
    acceptedRows=rows;acceptedMatch=match;
    IRGEOfferGallery.present(match,project);
    applyMatch(match,0);selectMode('2d');
    return;
   }
   if(!applyMatch(match,savedIndex>=0?savedIndex:preferred)){
    result.hidden=true;e('jumpPlan').hidden=true;
    setRecovery('Подходящий план не найден. Попробуйте увеличить допустимые габариты.','Изменить параметры',reviseBrief);
    e('planOrigin').textContent='';e('chatProgress').textContent='Уточните параметры';return;
   }
   acceptedMatch=match;
   acceptedRows=rows;
   result.hidden=false;result.inert=false;studio.dataset.recovery='false';e('jumpPlan').hidden=false;empty.hidden=true;
   const compare=e('compareSection');if(compare)compare.hidden=Boolean(project.customerFlow)||options.length<2;
   if(animate||!preview)selectMode('2d');preview=true;
   e('chatProgress').textContent='Эскиз готов';e('planOrigin').textContent='';
   if(q.planId&&savedIndex<0){
    const message='Сохранённая планировка недоступна. Выберите актуальный вариант ниже.';
    setRecovery(message);
    bubble('assistant',message);
   }
   else if(announce&&preview&&!animate)bubble('assistant','Планировки обновлены.');
   setChips([]);
   if(q.planId&&savedIndex<0)persist();else rememberVersion();
   e('resume').hidden=!safe.read();
  };
  const local=()=>IRGEOffer.resolve(q,{...settings,requestId:q.requestId});
  if(document.documentElement.dataset.planServer==='enabled'){
   e('chatProgress').textContent='Подбираю план';
   chips.replaceChildren();persist();e('resume').hidden=!safe.read();
   const response=premium?premium.match(q,settings):fetch('/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({brief:{area:q.area,bed:q.bed,bath:q.bath,utility:q.utility},options:settings,requestId:q.requestId})});
   response
    .then(async r=>{
     if(serial!==latestRequest||q.requestId!==project.requestId)return;
     if(!pilot&&[400,413,415,422].includes(r.status)){matchFailure('Сервис не принял эти параметры. Проверьте площадь, количество комнат и ограничения габаритов.');return;}
      if(!r.ok){
      const reason=(await r.json().catch(()=>null))?.error;
       if(pilot){
        matchFailure(pilot.message(reason,r.status),r.status===503?()=>showResult(announce,animate,preferred):null);
        return;
       }
      if(reason==='demo_read_only'){matchFailure('В конкурсном режиме доступны только подготовленные дома.');return;}
      if(reason==='generation_workers_unavailable'){
       matchFailure('Подготовка домов временно недоступна. Ваши параметры сохранены.',()=>showResult(announce,animate,preferred));return;
      }
      throw Error('match service unavailable');
     }
     const match=await r.json();
     if(q.requestId!==project.requestId)return;
     if(!Array.isArray(match?.plans)||(!match.plans.length&&match.origin!=='unavailable'))throw Error('invalid match response');
     finish(match);
     premium?.track(match);
    })
    .catch(()=>{
     if(serial!==latestRequest||q.requestId!==project.requestId)return;
     matchFailure('Не удалось связаться с сервисом подбора. Ваши параметры сохранены. Повторите подбор.',()=>showResult(announce,animate,preferred));
    });return;
  }
  try{finish(local());}catch{finish({origin:'unavailable',plans:[]});}
 }
 const pending=()=>nextQuestion(project,project.source==='catalogue');
 function question(){
  tags();const q=pending();
  if(q){const [k,p,choices]=q;const asked=prompts.filter(([k])=>valid(k,project[k])).length;
   e('chatProgress').textContent='Вопрос '+(asked+1)+' из 5';bubble('assistant',p);
   if(k==='bed'&&valid('family',project.family)){const n=project.family<=2?1:project.family<=4?2:3;setChips([n+(n===1?' спальня':' спальни'),'3 спальни','4 спальни'].filter((s,i,a)=>a.indexOf(s)===i));}
   else setChips(choices);return;
  }
  if(project.area<minArea(project)){const target=Math.ceil(minArea(project)/5)*5;
   e('chatProgress').textContent='Уточнение площади';bubble('assistant','Для этого набора комнат в демо нужна площадь от '+minArea(project)+' м². Увеличить площадь до '+target+' м² или уменьшить число комнат?');setChips([target+' м²','2 спальни','1 санузел']);return;
  }
  e('chatProgress').textContent='Планировки готовы';showResult();
 }
 function start(initial=''){
  project={workspaceId:requestToken()};history=[];log.replaceChildren();preview=false;result.hidden=true;e('jumpPlan').hidden=true;e('emptyPlan').hidden=false;setStudy(true);
  dispatchProject('irge:project-context',project);
  if(initial)receive(initial,true);else question();
 }
 function applyChanges(entries){
  if(entries.some(([key,value])=>project[key]!==value)){delete project.requestId;delete project.planId;}
  for(const [key,value] of entries)project[key]=value;
 }
 function receive(raw,first=false){
  const s=raw.trim().slice(0,400);if(!s)return;
  if(/^начать заново$/i.test(s)){resetToBrief();return;}
  if(!active){start(s);return;}
  bubble('user',s);input.value='';
  const q=pending(),expected=q?.[0]??(project.area<minArea(project)?'area':null);
  const found={...parseBriefDescription(s),...parse(s,expected)};
  if(display?.imperial&&expected==='area'&&/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(s))found.area=display.areaMeters(Number(s.replaceAll(',','')),true);
  if(display?.lang==='en'&&expected==='utility'&&/^(yes|no)[.!]?$/i.test(s))found.utility=/^yes/i.test(s);
  if(found.unsupportedFloor){bubble('assistant','Сейчас доступен один этаж. Могу подобрать одноэтажный дом с тем же набором комнат.');delete found.unsupportedFloor;e('chatProgress').textContent='Доступен 1 этаж';setChips(['Продолжить с одним этажом']);project.pendingFloor=true;applyChanges(Object.entries(found).filter(([key,value])=>valid(key,value)));return;}
  if(project.pendingFloor){if(!/одним|один|1 этаж|одноэтаж|\bone[ -]story\b/i.test(s)){bubble('assistant','Выберите одноэтажный вариант, если он подходит.');return;}delete project.pendingFloor;question();return;}
  const entries=Object.entries(found);if(entries.length){const bad=entries.find(([k,v])=>!valid(k,v));if(bad){bubble('assistant','Доступны 45–240 м², 1–5 спален, 1–3 санузла и 1–12 жильцов.');return;}applyChanges(entries);question();return;}
  if(first){bubble('assistant','Уточню параметры по одному, чтобы собрать эскиз.');question();}
  else{const m=pending();bubble('assistant',m?'Выберите вариант ответа или введите число.':'Сейчас я могу изменить площадь, число спален, число санузлов и наличие котельной. Например, «150 м², 4 спальни».');}
 }
 form.onsubmit=x=>{x.preventDefault();receive(input.value);if(active&&preview&&!result.inert)persist();};
 function resetToBrief(){revising=false;openIntake(true);}
 function openBrief(p,animate=false,save=true,stage=false){
  if(p?.catalogueId){
   if(openCatalogue(p.catalogueId,save))return true;
   const {catalogueId,...brief}=p;
   p=brief;
  }
  if(!p||nextQuestion(p,p.source==='catalogue')||p.area<minArea(p))return false;
  if(home.open)home.close();
  awaitingChoice=stage;
  cataloguePreview=!save;e('catalogueKeep').hidden=save;
  const {transcript,...brief}=p;
  project={...brief,workspaceId:p.workspaceId||requestToken()};history=[];preview=false;input.value='';log.replaceChildren();
  if(stage){active=false;entry.hidden=true;studio.hidden=true;}
  else{window.IRGEOfferGallery?.close();setStudy(true);}
  tags();
  setChips([]);
  if(Array.isArray(transcript)&&transcript.length){
   for(const message of transcript.slice(-15))if(['assistant','user'].includes(message?.who)&&typeof message.txt==='string')bubble(message.who,message.txt.slice(0,400));
  }else if(project.wishes)bubble('user',project.wishes);
  if(!stage)dispatchProject('irge:project-context',{...project,legacy:!p.workspaceId});
  e('chatProgress').textContent='Подбираю план';
  showResult(false,animate,[0,1,2,3,4].includes(p.variant)?p.variant:0);return true;
 }
 function openCatalogue(id,save=false){
  if(typeof IRGECatalogue==='undefined'||typeof IRGEHybrid==='undefined')return false;
  const row=IRGECatalogue.byId(id)||IRGEHybrid.find(plan=>plan.catalogueId===id);
  if(!row)return false;
  const plan=row.plan||row, brief=row.brief||{area:plan.area,bed:3,bath:2,utility:false};
  ++latestRequest;
  cataloguePreview=!save;
  const legacyId='catalogue:'+id;
  project={...brief,source:'catalogue',catalogueId:id,workspaceId:legacyId,requestId:legacyId};
  history=[];log.replaceChildren();setChips([]);
  setStudy(true);tags();
  e('area').value=brief.area;e('bed').value=brief.bed;e('bath').value=brief.bath;e('utility').checked=brief.utility;
  e('assistantTitle').textContent='Проект из каталога';
  e('drawingKind').textContent='Эскиз из каталога';
  e('chatProgress').textContent='Эскиз готов';
  e('planOrigin').textContent='';
  e('compareSection').hidden=true;
  e('jumpPlan').hidden=false;
  e('catalogueKeep').hidden=save;
  dispatchProject('irge:project-context',project);
  empty.hidden=true;result.hidden=false;result.inert=false;studio.dataset.recovery='false';
  applyMatch({plans:[plan],rows:[{source:'catalogue',id}]},0);
  acceptedRows=[{id}];
  selectMode('2d');preview=true;
  if(save)rememberVersion();
  e('resume').hidden=!safe.read();
  return true;
 }
 document.addEventListener('irge:catalogue-choice',event=>openCatalogue(event.detail));
 document.addEventListener('irge:catalogue-custom',event=>{
  resetToBrief();
  e('describeOpen').click();
  e('houseDescription').value=event.detail;
 });
 e('catalogueKeep').onclick=()=>{
  cataloguePreview=false;rememberVersion();
  e('catalogueKeep').hidden=true;
  e('resume').hidden=false;
  e('chatProgress').textContent='Эскиз сохранён';
 };
 document.addEventListener('shanyraq:ready',ev=>{
  const {photo,...brief}=ev.detail;
  const fresh=!revising;
  brief.workspaceId=fresh?requestToken():project.workspaceId;
  const canReplay=rehearsal&&['area','bed','bath','utility','width','depth','allowRotation'].every(key=>brief[key]===demo[key]);
  if(premium&&demo&&!canReplay){
   e('intakeLimitsError').textContent=demoOnly?'Новая генерация недоступна в конкурсном режиме.':'Для показа укажите параметры подготовленного примера.';
   return;
  }
  if(canReplay){
   brief.requestId=demo.requestId;
  }
  if(!fresh){brief.transcript=history.slice(-15);brief.customerFlow=project.customerFlow;}
  revising=false;
  if(customerJourney&&(fresh||brief.customerFlow)){stagedPhoto=photo??(awaitingChoice?stagedPhoto:null);openBrief(brief,true,true,true);return;}
  if(!openBrief(brief,true))return;
  if(fresh)document.dispatchEvent?.(new Event('irge:project-created'));
  if(photo&&typeof CustomEvent==='function')document.dispatchEvent(new CustomEvent('irge:site-photo',{detail:photo}));
 });
 let committing=false;
 document.addEventListener('irge:offer-confirm',async event=>{
  const index=event.detail;
  const row=acceptedRows[index];
  if(committing||!awaitingChoice||!row||!acceptedMatch||!options[index])return;
  if(pilot){
   const key=acceptedMatch.key, brief=project, status=e('offerSelectionStatus');
   const control=document.querySelector(`[data-offer-index="${index}"] .offer-approve`);
   status.hidden=false;status.textContent=display.t('Сохраняем выбор…','Saving your selection…');
   committing=true;if(control)control.disabled=true;
   try {await pilot.select(key,row.id);}
   catch(error) {status.textContent=error.message;return;}
   finally {committing=false;if(control)control.disabled=false;}
   if(!awaitingChoice||project!==brief||acceptedMatch?.key!==key)return;
   status.hidden=true;
   pilot.stop();
  }
  const fresh=!project.customerFlow;
  awaitingChoice=false;
  project.customerFlow=true;
  IRGEOfferGallery.close();
  setStudy(true);tags();
  result.hidden=false;result.inert=false;empty.hidden=true;studio.dataset.recovery='false';
  e('compareSection').hidden=true;
  e('jumpPlan').hidden=false;e('chatProgress').textContent='Эскиз готов';e('planOrigin').textContent='';
  choose(index);selectMode('2d');preview=true;
  dispatchProject('irge:project-context',project);
  if(fresh)document.dispatchEvent(new Event('irge:project-created'));
  if(stagedPhoto)document.dispatchEvent(new CustomEvent('irge:site-photo',{detail:stagedPhoto}));
  stagedPhoto=null;
  rememberVersion();if(!pilot){store(draftKey,null);e('resume').hidden=false;}
 });
 document.addEventListener('irge:offer-edit',()=>{
  if(!awaitingChoice)return;
  e('offerSelectionStatus').hidden=true;
  openIntake();
  document.dispatchEvent(new CustomEvent('irge:edit-offer',{detail:project}));
 });
 e('backToOffer').onclick=()=>{
  if(!customerJourney||!acceptedMatch||!project.customerFlow)return;
  awaitingChoice=true;studio.hidden=true;
  IRGEOfferGallery.present(acceptedMatch,project,true);
  premium?.track(acceptedMatch);
 };
 document.addEventListener('irge:project-open',event=>openBrief(event.detail));
 e('resetProject').onclick=resetToBrief;
 e('resume').hidden=!safe.read();
 e('resume').onclick=()=>{const p=safe.read();if(!openBrief(p))openIntake(true);};
 e('brandHome').onclick=x=>{x.preventDefault();if(competitionMode)location.assign(location.pathname);else{pilot?.address(null);showEntry();}};
 function showEntry(){
  ++latestRequest;awaitingChoice=false;
  pilot?.stop();
  window.IRGEOfferGallery?.close();
  studio.hidden=true;entry.hidden=false;
  window.scrollTo(0,0);
 }
 const info=e('filmDialog'), video=e('film');
 let filmTrigger=null, filmChosen=false;
 function openFilm(trigger=null){
  if(info.open)return;
  filmTrigger=trigger;filmChosen=false;
  if(!video.getAttribute('src')){video.preload='metadata';video.src=video.dataset.src;}
  info.showModal();
 }
 function showFilmHouse(){
  ++latestRequest;stopReveal();
  if(home.open)home.close();
  entry.hidden=true;studio.hidden=false;result.inert=false;
  active=false;preview=false;cataloguePreview=false;project={};history=[];log.replaceChildren();
  e('catalogueKeep').hidden=true;chips.replaceChildren();
  studio.dataset.sample='false';studio.dataset.filmHouse='true';e('filmOpen').hidden=false;
  e('backToOffer').hidden=true;
  e('assistantTitle').textContent='Дом из демо IRGE';
  e('drawingKind').textContent='Эскиз из ролика';
  e('briefStatus').textContent='118 м² · 3 спальни · 2 санузла';
  e('compareSection').hidden=true;e('emptyPlan').hidden=true;
  e('jumpPlan').hidden=true;result.hidden=false;
  const plan=IRGECinema.plan();
  applyMatch({plans:[plan],rows:[{source:'film'}]},0);
  yaw=-2.38;elevation=.67;zoom=1;
  selectMode('3d');
  e('chosenPlanIndex').textContent='Демо · план из ролика';
  e('planOrigin').textContent='Исходная 3D-модель дома. В прогулке доступны фасад и четыре панорамные точки внутри.';
  e('assistantTitle').focus({preventScroll:true});window.scrollTo(0,0);
 }
 e('filmOpen').onclick=()=>openFilm(e('filmOpen'));
 e('filmFromIntro').onclick=()=>openFilm(e('filmFromIntro'));
 info.addEventListener('close',()=>{
  video.pause();
  if(!filmChosen&&filmTrigger?.isConnected)filmTrigger.focus({preventScroll:true});
 });
 e('filmClose').onclick=()=>info.close();
 e('filmHouse').onclick=()=>{filmChosen=true;info.close();showFilmHouse();};
 if(!pilot&&(params.get('demo')===IRGECinema.id||document.body.dataset.pitchStart==='true')){
  showFilmHouse();
  if(params.get('view')==='film')openFilm(e('filmOpen'));
  else if(params.get('pitch')==='1'||params.get('view')==='panorama'||document.body.dataset.pitchStart==='true'){
   document.addEventListener('DOMContentLoaded',()=>e('tourOpen').click(),{once:true});
  }else if(/^https?:$/.test(location.protocol)){
   document.addEventListener('DOMContentLoaded',()=>e('to3d').click(),{once:true});
  }
 }else if(customerJourney){
  async function reopenLinkedOffer(){
   const restored=await premium?.reopen();
   return Boolean(restored&&openBrief(restored,false,true,true));
  }
  if(premium)window.addEventListener('hashchange',()=>{void reopenLinkedOffer();});
  document.addEventListener('DOMContentLoaded',async()=>{
   const intake=display?.takeIntake();
   const reload=display?.takeReload();
   if(pilot){
    pilot.boot({showLanding:showEntry,
     start:()=>{showEntry();openIntake(true);if(intake)document.dispatchEvent(new CustomEvent('irge:restore-intake',{detail:intake}));},
     openProject:brief=>openBrief(brief,false,true,!brief.planId)});
    return;
   }
   if(intake){showEntry();openIntake(true);document.dispatchEvent(new CustomEvent('irge:restore-intake',{detail:intake}));return;}
   if(reload==='workspace'&&openBrief(safe.read(),false,true))return;
   if(reload==='offer'&&openBrief(readProject(draftKey),false,true,true))return;
   if(await reopenLinkedOffer())return;
   if(prepared&&openBrief(demo,false,true,true))return;
   if(rehearsal){showEntry();openIntake(true);return;}
   const saved=safe.read();
   const draft=readProject(draftKey);
   if(draft&&openBrief(draft,false,true,true))return;
   if(openBrief(saved,false,true,Boolean(saved&&!saved.planId&&!saved.catalogueId)))return;
   showEntry();
   if(!stored(visitKey)){store(visitKey,'1');openIntake(true);}
  },{once:true});
 }else if(!openBrief(safe.read()))showEntry();
})();
