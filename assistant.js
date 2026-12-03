'use strict';
(()=>{
 const e=id=>document.getElementById(id), form=e('chatForm'),input=e('chatInput'),log=e('messages'),chips=e('choices'),home=e('welcome'),studio=e('workspace'),result=e('drawing'),storage='shanyraq-brief-v1';
 let project={},history=[],active=false,preview=false,cataloguePreview=false;
 const safe={read(){try{return JSON.parse(localStorage.getItem(storage)||'null')}catch{return null}},write(o){try{localStorage.setItem(storage,JSON.stringify(o))}catch{}},clear(){try{localStorage.removeItem(storage)}catch{}}};
 function bubble(who,txt){history.push({who,txt});const p=document.createElement('p');p.className='bubble '+who;p.textContent=txt;log.append(p);log.scrollTop=log.scrollHeight;}
 function setStudy(show){delete studio.dataset.filmHouse;e('filmOpen').hidden=true;active=show;if(show){studio.dataset.sample='false';e('assistantTitle').textContent='План вашего дома';e('drawingKind').textContent='Ваш эскиз';e('assistantTitle').focus({preventScroll:true});}else stopReveal();window.scrollTo(0,0);}
 function showExample(){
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
  const hasPlan=active||studio.dataset.filmHouse==='true';
  e('introSkip').textContent=hasPlan?'Вернуться к плану':'Посмотреть пример';
  e('introClose').setAttribute('aria-label',hasPlan?'Закрыть опрос и вернуться к плану':'Закрыть опрос и открыть пример');
  stopReveal();if(!home.open)home.showModal();e('introQuestion').focus({preventScroll:true});
 }
 function closeIntake(){if(home.open)home.close();e('resetProject').focus({preventScroll:true});}
 e('introClose').onclick=closeIntake;e('introSkip').onclick=closeIntake;
 home.addEventListener('cancel',ev=>{ev.preventDefault();closeIntake();});
 function setChips(labels){chips.replaceChildren(...labels.map(s=>{const b=document.createElement('button');b.type='button';b.textContent=s;b.onclick=()=>receive(s);return b;}));}
 function tags(){const a=[];if(valid('family',project.family))a.push(project.family+' чел.');if(valid('area',project.area))a.push(project.area+' м²');if(valid('bed',project.bed))a.push('Спальни: '+project.bed);if(valid('bath',project.bath))a.push('Санузлы: '+project.bath);if(valid('utility',project.utility))a.push(project.utility?'С котельной':'Без котельной');e('briefStatus').textContent=a.length?a.join(' · '):'Параметры появятся здесь';}
 const persist=()=>{if(!cataloguePreview)safe.write({...project,variant:selected});};
 document.addEventListener('irge:variant-selected',()=>{if(active&&preview)persist();});
 let latestRequest=0;
 function matchFailure(message, retry){
  e('chatProgress').textContent=retry?'Подбор временно недоступен':'Проверьте параметры';
  bubble('assistant',message);
  const b=document.createElement('button');
  b.type='button';b.textContent=retry?'Повторить подбор':'Уточнить параметры';b.onclick=retry||(()=>openIntake());
  chips.replaceChildren(b);b.focus({preventScroll:true});
 }
 const requestToken=()=>globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
 function showResult(announce=true,animate=false,preferred=preview?selected:0){
  project.requestId ||= requestToken();
  const serial=++latestRequest,q={...project};
  e('area').value=q.area;e('bed').value=q.bed;e('bath').value=q.bath;e('utility').checked=q.utility;
  const settings={width:q.width,depth:q.depth,allowRotation:q.allowRotation};
  const finish=(match)=>{
   if(serial!==latestRequest)return;
   if(!applyMatch(match,preferred)){
    result.hidden=true;e('emptyPlan').hidden=false;e('emptyPlan').querySelector('p').textContent='Под эти ограничения подходящий эскиз не найден. Уточните габариты или комнаты.';
    setChips(['Начать заново']);e('planOrigin').textContent='';e('chatProgress').textContent='Уточните параметры';bubble('assistant','Не получилось собрать эскиз с этими ограничениями. Попробуйте увеличить допустимые размеры или уменьшить число комнат.');return;
   }
   result.hidden=false;e('jumpPlan').hidden=false;e('emptyPlan').hidden=true;
   const compare=e('compareSection');if(compare)compare.hidden=options.length<2;
   if(animate||!preview)selectMode('2d');preview=true;
   const origin=match.reused?'Открыта сохранённая подборка':options.length+' из 5 вариантов · '+match.initialCount+' из базы · '+match.newCount+' новых';
   e('chatProgress').textContent='Эскиз готов';e('planOrigin').textContent=origin;
   if(announce||animate)bubble('assistant',origin+'. Начните с 2D или откройте 3D и примерку на участке.');
   setChips(planActions(project));persist();e('resume').hidden=!safe.read();
  };
  const local=()=>IRGEOffer.resolve(q,{...settings,requestId:q.requestId});
  if(document.documentElement.dataset.planServer==='enabled'){
   e('chatProgress').textContent='Подбираю план';
   chips.replaceChildren();persist();e('resume').hidden=!safe.read();
   fetch('/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({brief:{area:q.area,bed:q.bed,bath:q.bath,utility:q.utility},options:settings,requestId:q.requestId})})
    .then(async r=>{
     if(serial!==latestRequest||q.requestId!==project.requestId)return;
     if([400,413,415,422].includes(r.status)){matchFailure('Сервис не принял эти параметры. Проверьте площадь, количество комнат и ограничения габаритов.');return;}
     if(!r.ok)throw Error('match service unavailable');
     const match=await r.json();
     if(q.requestId!==project.requestId)return;
     if(!Array.isArray(match?.plans)||(!match.plans.length&&match.origin!=='unavailable'))throw Error('invalid match response');
     finish(match);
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
  project={};history=[];log.replaceChildren();preview=false;result.hidden=true;e('jumpPlan').hidden=true;e('emptyPlan').hidden=false;setStudy(true);
  if(initial)receive(initial,true);else question();
 }
 function receive(raw,first=false){
  const s=raw.trim().slice(0,400);if(!s)return;
  if(/^начать заново$/i.test(s)){resetToBrief();return;}
  if(!active){start(s);return;}
  bubble('user',s);input.value='';
  const q=pending(), found=parse(s,q?.[0]??(project.area<minArea(project)?'area':null));
  if(found.unsupportedFloor){bubble('assistant','Сейчас демо строит только один этаж. Могу сделать одноэтажный вариант с тем же набором комнат.');delete found.unsupportedFloor;e('chatProgress').textContent='Доступен 1 этаж';setChips(['Продолжить с одним этажом']);project.pendingFloor=true;Object.entries(found).forEach(([k,v])=>{if(valid(k,v))project[k]=v;});return;}
  if(project.pendingFloor){if(!/одним|один|1 этаж|одноэтаж/i.test(s)){bubble('assistant','Выберите одноэтажный вариант, если он подходит.');return;}delete project.pendingFloor;question();return;}
  const entries=Object.entries(found);if(entries.length){const bad=entries.find(([k,v])=>!valid(k,v));if(bad){bubble('assistant','В демо этот параметр вне диапазона. Доступны 45–240 м², 1–5 спален, 1–3 санузла и 1–12 жильцов.');return;}if(entries.some(([k,v])=>project[k]!==v))delete project.requestId;for(const [k,v] of entries)project[k]=v;question();return;}
  if(first){bubble('assistant','Уточню параметры по одному, чтобы собрать эскиз.');question();}
  else{const m=pending();bubble('assistant',m?'Не получилось выделить ответ. Можно нажать один из вариантов ниже или ответить числом.':'В этой версии можно изменить площадь, число спален или санузлов и наличие котельной. Например: «150 м², 4 спальни».');}
 }
 form.onsubmit=x=>{x.preventDefault();receive(input.value);};
 function resetToBrief(){openIntake(true);}
 function openBrief(p,animate=false,save=true){
  if(!p||nextQuestion(p,p.source==='catalogue')||p.area<minArea(p))return false;
  if(home.open)home.close();
  cataloguePreview=!save;e('catalogueKeep').hidden=save;
  project={...p};history=[];preview=false;input.value='';log.replaceChildren();setStudy(true);tags();
  e('chatProgress').textContent='Подбираю план';
  showResult(false,animate,[0,1,2,3,4].includes(p.variant)?p.variant:0);return true;
 }
 document.addEventListener('shanyraq:ready',ev=>openBrief(ev.detail,true));
 e('resetProject').onclick=resetToBrief;
 e('resume').hidden=!safe.read();
 e('resume').onclick=()=>{const p=safe.read();if(!openBrief(p))openIntake(true);};
 e('brandHome').onclick=x=>{x.preventDefault();window.scrollTo(0,0);};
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
  active=false;preview=false;cataloguePreview=false;project={};history=[];log.replaceChildren();
  e('catalogueKeep').hidden=true;chips.replaceChildren();
  studio.dataset.sample='false';studio.dataset.filmHouse='true';e('filmOpen').hidden=false;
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
 const params=new URLSearchParams(location.search);
 if(params.get('demo')===IRGECinema.id||document.body.dataset.pitchStart==='true'){
  showFilmHouse();
  if(params.get('view')==='film')openFilm(e('filmOpen'));
  else if(params.get('view')!=='3d')document.addEventListener('DOMContentLoaded',()=>e('tourOpen').click(),{once:true});
 }else if(!openBrief(safe.read())){showExample();openIntake();}
})();
