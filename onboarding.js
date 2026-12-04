'use strict';
(()=>{
 const d=document,e=id=>d.getElementById(id), form=e('wizardForm'), choices=e('introChoices'), back=e('introBack'),next=e('introNext');
 const hosted=/^https?:$/.test(location.protocol)&&new URLSearchParams(location.search).get('pitch')!=='1';
 const steps=[
  ...(hosted?[{k:'floors',group:'Этажность',q:'Сколько этажей в вашем доме?',hint:'Для одноэтажного дома доступны планировки и прогулка внутри.',opts:[['1','Один этаж'],['2','Два этажа',true],['3','Три и больше',true]]}]:[]),
  {k:'family',group:'01 / Жители',q:'Кто будет жить в доме?',hint:'Учитываем, сколько людей будут пользоваться домом каждый день.',opts:[['1','Один человек'],['2','Двое'],['3','Трое'],['4','Четверо'],['5','Пять человек'],['more','Больше пяти']]},
  {k:'area',group:'02 / Площадь',q:'На какую площадь дома ориентируемся?',hint:'Площадь по наружному контуру дома. Можно указать от 45 до 240 м².',opts:[['60','60 м²'],['85','85 м²'],['120','120 м²'],['150','150 м²']]},
  {k:'bed',group:'03 / Спальни',q:'Сколько нужно спален?',hint:'Укажите именно отдельные спальни; гостиная и кухня уже в плане.',opts:[['1','Одна'],['2','Две'],['3','Три'],['4','Четыре'],['5','Пять']]},
  {k:'bath',group:'04 / Санузлы',q:'Сколько нужно санузлов?',hint:'Если их два, подберём гостевой у общей зоны и семейный ближе к спальням.',opts:[['1','Один'],['2','Два'],['3','Три']]},
  {k:'utility',group:'05 / Технические помещения',q:'Нужна отдельная котельная?',hint:'Её можно добавить позже, вернувшись к параметрам проекта.',opts:[['yes','Нужна'],['no','Не нужна']]},
 ];
 let answers={},step=0,areaNote='',past=[],viaText=false,describing=false;
 const context=e('projectIntake'),wishes=e('intakeWishes'),contextError=e('intakeLimitsError');
 const total=steps.length+1;
 const answered=(k,value)=>k==='floors'?value===1:valid(k,value);
 e('introProgress').max=total;
 e('stepMeter').replaceChildren(...Array.from({length:total},()=>d.createElement('i')));
 function draw(){
  const it=steps[step], raw=answers[it.k], filled=answered(it.k,raw);
  e('introStep').textContent=(step+1)+' из '+total+'  ·  '+it.group.split(' / ').at(-1);e('introQuestion').textContent=it.q;e('introHint').textContent=it.k==='bed'&&valid('family',answers.family)?it.hint+' Для '+answers.family+' чел. ориентир: '+(answers.family<=2?1:answers.family<=4?2:3)+'.':it.hint;
  e('introCount').textContent=(step+1)+' / '+total;
  e('introProgress').value=step+1;
  Array.from(e('stepMeter').children).forEach((seg,i)=>seg.dataset.state=i===step?'current':i<step?'done':'pending');
  e('introSkip').hidden=step!==0;
  e('describeOpen').hidden=step!==0||describing;
  e('introError').textContent=areaNote;back.hidden=viaText?!past.length:step===0;next.textContent='Далее';
  const btns=it.opts.map(([v,label,unavailable])=>{
   const b=d.createElement('button');b.type='button';b.className='answer-option';b.textContent=label;
   if(unavailable){b.disabled=true;const note=d.createElement('small');note.textContent='Пока недоступно';b.append(note);}
   b.setAttribute('aria-pressed',String(v==='more'?raw>=6:it.k==='utility'?typeof raw==='boolean'&&raw===(v==='yes'):raw===+v));
   b.onclick=()=>{areaNote='';if(v==='more'){answers.family=6;draw();e('introDetail').focus();return;}answers[it.k]=it.k==='utility'?v==='yes':+v;draw();choices.querySelector('[aria-pressed="true"]')?.focus();};
   return b;
  });choices.replaceChildren(...btns);
  const detail=e('introDetail'), showArea=it.k==='area', showMore=it.k==='family'&&raw>=6;
  e('introDetailWrap').hidden=!showArea&&!showMore;
  e('introDetailLabel').textContent=showArea?'Точная площадь, м²':'Сколько человек (6–12)';
  detail.min=showArea?45:6;detail.max=showArea?240:12;detail.value=(showArea||showMore)&&Number.isFinite(raw)?raw:'';
  next.disabled=!filled;
  e('walkDemoFromIntro').hidden=step!==0||describing;
 }
 e('introDetail').addEventListener('input',ev=>{const k=steps[step].k,v=ev.target.valueAsNumber;answers[k]=v;next.disabled=!valid(k,v);for(const b of choices.children){const opt=steps[step].opts[[...choices.children].indexOf(b)][0];b.setAttribute('aria-pressed',String(opt==='more'?v>=6:+opt===v));}});
 function animateStep(){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  for(const node of [e('modalStage'),choices]){for(const a of node.getAnimations())a.cancel();node.animate([{opacity:.45,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:190,easing:'ease-out'});}
 }
 const df=e('describeForm'),description=e('houseDescription'), describeOpen=e('describeOpen');
 function setDescribe(value,focus=true){
  describing=value;context.hidden=true;form.hidden=value;df.hidden=!value;describeOpen.hidden=value||step!==0;
  describeOpen.setAttribute('aria-expanded',String(value));
  e('stepMeter').hidden=value;e('introStep').textContent=value?'Быстрый старт':e('introStep').textContent;
  if(value){e('walkDemoFromIntro').hidden=true;e('introQuestion').textContent='Опишите свой дом';e('introHint').textContent='Укажите то, что уже знаете. Подберём варианты для сравнения.';if(focus)description.focus();}
  else{draw();if(focus)describeOpen.focus();}
 }
 function goTo(i){if(step!==i)past.push(step);step=i;draw();animateStep();e('introQuestion').focus();}
 function review(){
  const min=minArea(answers);
  if(answers.area<min){
   areaNote='Для выбранных комнат нужно от '+min+' м². Укажите большую площадь или измените число комнат.';goTo(steps.findIndex(item=>item.k==='area'));return;
  }
  form.hidden=true;df.hidden=true;describeOpen.hidden=true;context.hidden=false;
  e('stepMeter').hidden=false;
  e('introStep').textContent=total+' из '+total+'  ·  Ваш проект';
  e('introProgress').value=total;e('introCount').textContent=total+' / '+total;
  Array.from(e('stepMeter').children).forEach((seg,i)=>seg.dataset.state=i===steps.length?'current':'done');
  e('introQuestion').textContent='Участок, бюджет и пожелания';
  e('introHint').textContent='Заполните то, что уже известно. Остальное можно уточнить позже.';
  for(const [key,id] of [['width','intakeWidth'],['depth','intakeDepth']]){
   if(e(id).value===''&&answers[key])e(id).value=answers[key];
  }
  if(answers.allowRotation)e('intakeRotate').checked=true;
  if(answers.width||answers.depth)e('intakeLimits').open=true;
  e('introQuestion').focus();
 }
 context.onsubmit=event=>{
  event.preventDefault();
  const additional=wishes.value.trim(),changes=parseBriefDescription(additional);
  const unsupported=changes.unsupportedFloor||Object.keys(changes).some(k=>!valid(k,changes[k]));
  const details={...answers,...changes,wishes:additional};
  contextError.textContent='';
  if(unsupported||details.area<minArea(details)){
   contextError.textContent=unsupported?'Проверьте площадь, число комнат и этажность в пожеланиях. Сейчас доступен один этаж.':'Для выбранных комнат нужно от '+minArea(details)+' м².';
   wishes.focus();return;
  }
  for(const [key,id] of [['width','intakeWidth'],['depth','intakeDepth'],['budget','intakeBudget'],['rate','intakeRate']]){
   const field=e(id);
   if(!field.checkValidity()){
    if(key==='width'||key==='depth')e('intakeLimits').open=true;
    contextError.textContent=key==='budget'?'Укажите бюджет целым числом от 1 до 100 млрд ₸.':key==='rate'?'Укажите ставку целым числом от 1 до 100 млн ₸/м².':'Допустимые габариты дома — от 1 до 100 м.';
    field.focus();return;
   }
   if(field.value!=='')details[key]=Number(field.value);
   else if(key!=='budget'&&!Object.hasOwn(changes,key))delete details[key];
  }
  details.allowRotation=Boolean(details.width&&details.depth&&(e('intakeRotate').checked||changes.allowRotation));
  details.orientation=e('intakeOrientation').value;
  const photo=e('intakePhoto').files[0];
  if(photo&&(!['image/jpeg','image/png','image/webp'].includes(photo.type)||photo.size>15*1024*1024)){
   e('intakeLimits').open=true;contextError.textContent='Выберите JPG, PNG или WebP не больше 15 МБ.';e('intakePhoto').focus();return;
  }
  d.dispatchEvent(new CustomEvent('shanyraq:ready',{detail:{...details,photo}}));
 };
 e('projectIntakeBack').onclick=()=>{setDescribe(viaText,false);e('introQuestion').focus();};
 function advance(){
  if(!answered(steps[step].k,answers[steps[step].k]))return;
  areaNote='';
  const i=viaText?steps.findIndex(x=>!answered(x.k,answers[x.k])):(step<steps.length-1?step+1:-1);
  if(i>=0)goTo(i);else review();
 }
 df.onsubmit=ev=>{
  ev.preventDefault();
  const typed=description.value.trim(),out=parseBriefDescription(typed),err=e('describeError');
  if(out.unsupportedFloor){err.textContent='Сейчас IRGE строит только одноэтажные дома. Измените этажность в описании.';return;}
  const keys=Object.keys(out),bad=keys.find(k=>!valid(k,out[k]));
  if(bad){const names={family:'Жильцов может быть от 1 до 12.',area:'Укажите площадь от 45 до 240 м².',bed:'Укажите от 1 до 5 спален.',bath:'Укажите от 1 до 3 санузлов.'};err.textContent=names[bad]||'Габариты должны быть от 1 до 100 м.';return;}
  if(!keys.length){err.textContent='Укажите хотя бы один параметр, например «120 м²» или «3 спальни».';return;}
  viaText=true;past=[];answers={floors:1,...out};err.textContent='';setDescribe(false,false);
  const i=steps.findIndex(x=>!answered(x.k,answers[x.k]));
  if(i<0)review();else{step=i;draw();e('introQuestion').focus();}
 };
 describeOpen.onclick=()=>{e('describeError').textContent='';setDescribe(true);};
 e('describeBack').onclick=()=>setDescribe(false);
 description.oninput=()=>{e('describeError').textContent='';};
 form.onsubmit=ev=>{ev.preventDefault();advance();};
 back.onclick=()=>{step=viaText?(past.pop()??0):Math.max(0,step-1);areaNote='';draw();animateStep();e('introQuestion').focus();};
 d.addEventListener('shanyraq:reset',()=>{answers={};step=0;areaNote='';past=[];viaText=false;description.value='';context.reset();e('intakeLimits').open=false;contextError.textContent='';e('describeError').textContent='';setDescribe(false,false);});
 d.addEventListener('irge:edit-offer',event=>{
  answers={...event.detail};step=0;past=[];viaText=false;areaNote='';
  context.hidden=true;form.hidden=false;df.hidden=true;describing=false;draw();
 });
 draw();
})();
