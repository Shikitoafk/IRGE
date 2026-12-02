'use strict';
(()=>{
 const e=id=>document.getElementById(id), form=e('chatForm'),input=e('chatInput'),log=e('messages'),chips=e('choices'),home=e('welcome'),studio=e('workspace'),result=e('drawing'),storage='shanyraq-brief-v1';
 let project={},history=[],active=false,preview=false;
 const safe={read(){try{return JSON.parse(localStorage.getItem(storage)||'null')}catch{return null}},write(o){try{localStorage.setItem(storage,JSON.stringify(o))}catch{}},clear(){try{localStorage.removeItem(storage)}catch{}}};
 function bubble(who,txt){history.push({who,txt});const p=document.createElement('p');p.className='bubble '+who;p.textContent=txt;log.append(p);log.scrollTop=log.scrollHeight;}
 function setStudy(show){active=show;if(show){studio.dataset.sample='false';e('assistantTitle').textContent='План вашего дома';e('drawingKind').textContent='Ваш эскиз';e('assistantTitle').focus({preventScroll:true});}else stopReveal();window.scrollTo(0,0);}
 function showExample(){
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
  e('introSkip').textContent=active?'Вернуться к плану':'Посмотреть пример';
  e('introClose').setAttribute('aria-label',active?'Закрыть опрос и вернуться к плану':'Закрыть опрос и открыть пример');
  stopReveal();if(!home.open)home.showModal();e('introQuestion').focus({preventScroll:true});
 }
 function closeIntake(){if(home.open)home.close();e('resetProject').focus({preventScroll:true});}
 e('introClose').onclick=closeIntake;e('introSkip').onclick=closeIntake;
 home.addEventListener('cancel',ev=>{ev.preventDefault();closeIntake();});
 function setChips(labels){chips.replaceChildren(...labels.map(s=>{const b=document.createElement('button');b.type='button';b.textContent=s;b.onclick=()=>receive(s);return b;}));}
 function tags(){const a=[];if(valid('family',project.family))a.push(project.family+' чел.');if(valid('area',project.area))a.push(project.area+' м²');if(valid('bed',project.bed))a.push('Спальни: '+project.bed);if(valid('bath',project.bath))a.push('Санузлы: '+project.bath);if(valid('utility',project.utility))a.push(project.utility?'С котельной':'Без котельной');e('briefStatus').textContent=a.length?a.join(' · '):'Параметры появятся здесь';}
 const persist=()=>safe.write({...project,variant:selected});
 document.addEventListener('irge:variant-selected',()=>{if(active&&preview)persist();});
 function showResult(announce=true,animate=false,preferred=preview?selected:0){
  result.hidden=false;e('jumpPlan').hidden=false;e('emptyPlan').hidden=true;
  e('area').value=project.area;e('bed').value=project.bed;e('bath').value=project.bath;e('utility').checked=project.utility;
  regenerate(preferred);if(animate)revealPlan();else if(!preview)selectMode('3d');preview=true;
  if(announce)bubble('assistant','Готовы три одноэтажных эскиза. Сравните варианты в 2D и 3D или измените запрос.');
  setChips(planActions(project));
 }
 function question(){
  tags();const q=nextQuestion(project);
  if(q){const [k,p,choices]=q;const asked=prompts.filter(([k])=>valid(k,project[k])).length;
   e('chatProgress').textContent='Вопрос '+(asked+1)+' из 5';bubble('assistant',p);
   if(k==='bed'&&valid('family',project.family)){const n=project.family<=2?1:project.family<=4?2:3;setChips([n+(n===1?' спальня':' спальни'),'3 спальни','4 спальни'].filter((s,i,a)=>a.indexOf(s)===i));}
   else setChips(choices);return;
  }
  if(project.area<minArea(project)){const target=Math.ceil(minArea(project)/5)*5;
   e('chatProgress').textContent='Уточнение площади';bubble('assistant','Для этого набора комнат в демо нужна площадь от '+minArea(project)+' м². Увеличить площадь до '+target+' м² или уменьшить число комнат?');setChips([target+' м²','2 спальни','1 санузел']);return;
  }
  e('chatProgress').textContent='Планировки готовы';showResult();
  persist();e('resume').hidden=false;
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
  const q=nextQuestion(project), found=parse(s,q?.[0]??(project.area<minArea(project)?'area':null));
  if(found.unsupportedFloor){bubble('assistant','Сейчас демо строит только один этаж. Могу сделать одноэтажный вариант с тем же набором комнат.');delete found.unsupportedFloor;e('chatProgress').textContent='Доступен 1 этаж';setChips(['Продолжить с одним этажом']);project.pendingFloor=true;Object.entries(found).forEach(([k,v])=>{if(valid(k,v))project[k]=v;});return;}
  if(project.pendingFloor){if(!/одним|один|1 этаж|одноэтаж/i.test(s)){bubble('assistant','Выберите одноэтажный вариант, если он подходит.');return;}delete project.pendingFloor;question();return;}
  const entries=Object.entries(found);if(entries.length){const bad=entries.find(([k,v])=>!valid(k,v));if(bad){bubble('assistant','В демо этот параметр вне диапазона. Доступны 65–240 м², 1–5 спален, 1–3 санузла и 1–12 жильцов.');return;}for(const [k,v] of entries)project[k]=v;question();return;}
  if(first){bubble('assistant','Уточню параметры по одному, чтобы собрать эскиз.');question();}
  else{const m=nextQuestion(project);bubble('assistant',m?'Не получилось выделить ответ. Можно нажать один из вариантов ниже или ответить числом.':'В этой версии можно изменить площадь, число спален или санузлов и наличие котельной. Например: «150 м², 4 спальни».');}
 }
 form.onsubmit=x=>{x.preventDefault();receive(input.value);};
 function resetToBrief(){openIntake(true);}
 function openBrief(p,animate=false){
  if(!p||nextQuestion(p)||p.area<minArea(p))return false;
  if(home.open)home.close();
  project={...p};history=[];preview=false;input.value='';log.replaceChildren();setStudy(true);tags();
  e('chatProgress').textContent='Планировки готовы';
  bubble('assistant','План готов. Можно сравнить три планировки или попросить меня изменить площадь и комнаты.');
  showResult(false,animate,[0,1,2].includes(p.variant)?p.variant:0);persist();e('resume').hidden=false;return true;
 }
 document.addEventListener('shanyraq:ready',ev=>openBrief(ev.detail,true));
 e('resetProject').onclick=resetToBrief;
 e('resume').hidden=true;
 e('resume').onclick=()=>{const p=safe.read();if(!openBrief(p))openIntake(true);};
 e('brandHome').onclick=x=>{x.preventDefault();window.scrollTo(0,0);};
 if(!openBrief(safe.read())){showExample();openIntake();}
 const info=e('filmDialog'), video=e('film');
 e('filmOpen').onclick=()=>{if(!video.getAttribute('src')){video.preload='metadata';video.src=video.dataset.src;}info.showModal();};
 info.addEventListener('close',()=>video.pause());
 e('filmClose').onclick=()=>info.close();
})();
