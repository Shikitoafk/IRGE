'use strict';
(()=>{
 const d=document,e=id=>d.getElementById(id), form=e('wizardForm'), choices=e('introChoices'), back=e('introBack'),next=e('introNext');
 const steps=[
  {k:'family',group:'01 / Жители',q:'Кто будет жить в доме?',hint:'Начнём с жильцов. Дальше выберем площадь и комнаты.',opts:[['1','Один человек'],['2','Двое'],['3','Трое'],['4','Четверо'],['5','Пять человек'],['more','Больше пяти']]},
  {k:'area',group:'02 / Площадь',q:'На какую площадь дома ориентируемся?',hint:'Укажите площадь пятна одноэтажного дома, не площадь участка. Доступно 45–240 м².',opts:[['60','60 м²'],['85','85 м²'],['120','120 м²'],['150','150 м²']]},
  {k:'bed',group:'03 / Спальни',q:'Сколько нужно спален?',hint:'Укажите именно отдельные спальни; гостиная и кухня уже в плане.',opts:[['1','Одна'],['2','Две'],['3','Три'],['4','Четыре'],['5','Пять']]},
  {k:'bath',group:'04 / Санузлы',q:'Сколько нужно санузлов?',hint:'Если их два, подберём гостевой у общей зоны и семейный ближе к спальням.',opts:[['1','Один'],['2','Два'],['3','Три']]},
  {k:'utility',group:'05 / Технические помещения',q:'Нужна отдельная котельная?',hint:'Если пока не уверены, это можно изменить после опроса.',opts:[['yes','Нужна'],['no','Не нужна']]},
 ];
 let answers={},step=0,areaNote='',past=[],viaText=false,describing=false;
 function draw(){
  const it=steps[step], raw=answers[it.k], filled=valid(it.k,raw);
  e('introStep').textContent=(step+1)+' из '+steps.length+'  ·  '+it.group.split(' / ')[1];e('introQuestion').textContent=it.q;e('introHint').textContent=it.k==='bed'&&valid('family',answers.family)?it.hint+' Для '+answers.family+' чел. ориентир: '+(answers.family<=2?1:answers.family<=4?2:3)+'.':it.hint;
  e('introCount').textContent=(step+1)+' / '+steps.length;
  e('introProgress').value=step+1;
  Array.from(e('stepMeter').children).forEach((seg,i)=>seg.dataset.state=i===step?'current':i<step?'done':'pending');
  e('introSkip').hidden=step!==0;
  e('intakeLimits').hidden=!(describing||step===steps.length-1);
  e('describeOpen').hidden=step!==0||describing;
  e('introError').textContent=areaNote;back.hidden=viaText?!past.length:step===0;next.textContent=(viaText?steps.every((s,i)=>i===step||valid(s.k,answers[s.k])):step===steps.length-1)?'Показать план':'Далее';
  const btns=it.opts.map(([v,label])=>{
   const b=d.createElement('button');b.type='button';b.className='answer-option';b.textContent=label;
   b.setAttribute('aria-pressed',String(v==='more'?raw>=6:it.k==='utility'?typeof raw==='boolean'&&raw===(v==='yes'):raw===+v));
   b.onclick=()=>{areaNote='';if(v==='more'){answers.family=6;draw();e('introDetail').focus();return;}answers[it.k]=it.k==='utility'?v==='yes':+v;draw();choices.querySelector('[aria-pressed="true"]')?.focus();};
   return b;
  });choices.replaceChildren(...btns);
  const detail=e('introDetail'), showArea=it.k==='area', showMore=it.k==='family'&&raw>=6;
  e('introDetailWrap').hidden=!showArea&&!showMore;
  e('introDetailLabel').textContent=showArea?'Точная площадь, м²':'Сколько человек (6–12)';
  detail.min=showArea?45:6;detail.max=showArea?240:12;detail.value=(showArea||showMore)&&Number.isFinite(raw)?raw:'';
  next.disabled=!filled;
 }
 e('introDetail').addEventListener('input',ev=>{const k=steps[step].k,v=ev.target.valueAsNumber;answers[k]=v;next.disabled=!valid(k,v);for(const b of choices.children){const opt=steps[step].opts[[...choices.children].indexOf(b)][0];b.setAttribute('aria-pressed',String(opt==='more'?v>=6:+opt===v));}});
 function animateStep(){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  for(const node of [e('modalStage'),choices]){for(const a of node.getAnimations())a.cancel();node.animate([{opacity:.45,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:190,easing:'ease-out'});}
 }
 const df=e('describeForm'),description=e('houseDescription'), describeOpen=e('describeOpen');
 function setDescribe(value,focus=true){
  describing=value;form.hidden=value;df.hidden=!value;e('intakeLimits').hidden=!(value||step===steps.length-1);describeOpen.hidden=value||step!==0;
  describeOpen.setAttribute('aria-expanded',String(value));
  e('stepMeter').hidden=value;e('introStep').textContent=value?'Быстрый старт':e('introStep').textContent;
  if(value){e('introQuestion').textContent='Опишите свой дом';e('introHint').textContent='Получите план, объём и прогулку по комнатам.';if(focus)description.focus();}
  else{draw();if(focus)describeOpen.focus();}
 }
 function goTo(i){if(step!==i)past.push(step);step=i;draw();animateStep();e('introQuestion').focus();}
 function finish(){
  const min=minArea(answers);
  if(answers.area<min){
   areaNote='Для выбранных комнат нужно от '+min+' м². Укажите большую площадь или измените число комнат.';goTo(1);return;
  }
  const dims={};
  for(const [k,id] of [['width','intakeWidth'],['depth','intakeDepth']]){
   const el=e(id);
   if(el.value!==''&&!el.checkValidity()){e('intakeLimits').hidden=false;e('intakeLimits').open=true;e('intakeLimitsError').textContent='Габариты должны быть от 1 до 100 м.';el.focus();return;}
   if(el.value!=='')dims[k]=Number(el.value);
  }
  if(e('intakeRotate')?.checked&&(dims.width??answers.width)&&(dims.depth??answers.depth))dims.allowRotation=true;
  e('intakeLimitsError').textContent='';
  d.dispatchEvent(new CustomEvent('shanyraq:ready',{detail:{...answers,...dims}}));
 }
 function advance(){
  if(!valid(steps[step].k,answers[steps[step].k]))return;
  areaNote='';
  const i=viaText?steps.findIndex(x=>!valid(x.k,answers[x.k])):(step<steps.length-1?step+1:-1);
  if(i>=0)goTo(i);else finish();
 }
 df.onsubmit=ev=>{
  ev.preventDefault();
  const typed=description.value.trim(),out=parseBriefDescription(typed),err=e('describeError');
  if(out.unsupportedFloor){err.textContent='Сейчас IRGE строит только одноэтажные дома. Измените этажность в описании.';return;}
  const keys=Object.keys(out),bad=keys.find(k=>!valid(k,out[k]));
  if(bad){const names={family:'Жильцов может быть от 1 до 12.',area:'Укажите площадь от 45 до 240 м².',bed:'Укажите от 1 до 5 спален.',bath:'Укажите от 1 до 3 санузлов.'};err.textContent=names[bad]||'Габариты должны быть от 1 до 100 м.';return;}
  if(!keys.length){err.textContent='Укажите хотя бы один параметр, например «120 м²» или «3 спальни».';return;}
  viaText=true;past=[];answers={...out};err.textContent='';setDescribe(false,false);
  const i=steps.findIndex(x=>!valid(x.k,answers[x.k]));
  if(i<0)finish();else{step=i;draw();e('introQuestion').focus();}
 };
 describeOpen.onclick=()=>{e('describeError').textContent='';setDescribe(true);};
 e('describeBack').onclick=()=>setDescribe(false);
 description.oninput=()=>{e('describeError').textContent='';};
 form.onsubmit=ev=>{ev.preventDefault();advance();};
 back.onclick=()=>{step=viaText?(past.pop()??0):Math.max(0,step-1);areaNote='';draw();animateStep();e('introQuestion').focus();};
 d.addEventListener('shanyraq:reset',()=>{answers={};step=0;areaNote='';past=[];viaText=false;description.value='';e('intakeWidth').value=e('intakeDepth').value='';if(e('intakeRotate'))e('intakeRotate').checked=false;e('intakeLimits').open=false;e('intakeLimitsError').textContent='';e('describeError').textContent='';setDescribe(false,false);});
 draw();
})();
