'use strict';
const prompts=[
 ['family','Сколько человек будет жить в доме?',['2 человека','3 человека','4 человека','5 человек']],
 ['area','Какую площадь дома планируете?',['60 м²','85 м²','120 м²','150 м²']],
 ['bed','Сколько отдельных спален нужно?',['1 спальня','2 спальни','3 спальни','4 спальни','5 спален']],
 ['bath','Сколько санузлов нужно?',['1 санузел','2 санузла','3 санузла']],
 ['utility','Нужна отдельная котельная?',['Да, нужна','Нет, не нужна']],
];
const limits={family:[1,12],area:[45,240],bed:[1,5],bath:[1,3]};
const numbers={'ноль':0,'один':1,'одна':1,'одну':1,'двое':2,'два':2,'две':2,'трое':3,'три':3,'четверо':4,'четыре':4,'пятеро':5,'пять':5,'шестеро':6,'шесть':6};
const n='(\\d{1,4}|'+Object.keys(numbers).join('|')+')';
const fields={family:'человек[а-яё]*|люд[а-яё]*|жител[а-яё]*',area:'м[²2]|кв\\.?\\s*м(?:етр[а-яё]*)?|квадрат[а-яё]*',bed:'спальн[а-яё]*',bath:'сануз[а-яё]*|ванн[а-яё]*'};
const toN=x=>/^[0-9]+$/.test(x)?+x:numbers[x];
function parse(text, expected=null){
 const s=text.toLowerCase().replaceAll('ё','е').replace(/м\s*\^\s*2/g,'м2').replace(/(\d)\s+(?=м[²2])/g,'$1 ');const out={};
 for(const [k,a] of Object.entries(fields)){
  const amount=k==='area'?'(\\d{1,3}(?:[.,]\\d{1,2})?|'+Object.keys(numbers).join('|')+')':n;
  const boundary=k==='area'?'[^а-я0-9.,]':'[^а-я0-9]';
  const a1=s.match(new RegExp('(?:^|'+boundary+')'+amount+'\\s*(?:'+a+')','iu'));
  const a2=s.match(new RegExp('(?:'+a+')\\s*[:=—-]?\\s*'+amount+'(?:$|'+boundary+')','iu'));
  const m=a1||a2;if(m)out[k]=k==='area'&&/^\d/.test(m[1])?Number(m[1].replace(',','.')):toN(m[1]);
 }
 const dimensions=s.match(/(?:^|[^\d.,])(\d{1,3}(?:[.,]\d{1,3})?)\s*[×xх]\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*м(?![0-9²а-я])/iu);
 if(dimensions){out.width=Number(dimensions[1].replace(',','.'));out.depth=Number(dimensions[2].replace(',','.'));out.allowRotation=/можно\s+(?:развернуть|повернуть)|поворот\s+(?:разрешен|возможен|допустим)/iu.test(s)&&!/нельзя\s+(?:развернуть|повернуть)|без\s+поворота/iu.test(s);}
 if(/без\s+(?:отдельн[а-я]*\s+)?котельн|котельная\s+не\s+нуж|не\s+нуж[а-я]*\s+котельн|нет[,\s]+не\s+нуж|(?:убер[а-я]*|убрат[а-я]*|удал[а-я]*|исключ[а-я]*|не\s+добав[а-я]*)\s+(?:отдельн[а-я]*\s+)?котельн|котельн[а-я]*\s+(?:убер[а-я]*|убрат[а-я]*|удал[а-я]*|исключ[а-я]*)/.test(s))out.utility=false;
 else if(/котельн/.test(s))out.utility=true;
 const floors=s.match(new RegExp('(?:^|[^а-я0-9])'+n+'\\s*(?:[-–]\\s*(?:й|ой|ий|ый|го|ом|му)\\s*)?этаж','iu'));
 if((floors&&toN(floors[1])>1)||/(?:двух|трех|четырех|пяти)этаж|(?:втор|трет)[а-я]*\s+этаж/.test(s))out.unsupportedFloor=true;
 if(expected&&!(expected in out)){
  const exact=s.trim().replace(/[.!?]$/,'');
  if(expected==='utility'){if(/^(да(?:[,\s]+нужна)?|нужна)$/.test(exact))out.utility=true;if(/^(нет|не нужна)$/.test(exact))out.utility=false;}
  else if(/^\d{1,4}$/.test(exact)||Object.hasOwn(numbers,exact))out[expected]=toN(exact);
 }
 return out;
}
function parseBriefDescription(text){
 const out=parse(text),s=text.toLowerCase().replaceAll('ё','е');
 const family=s.match(new RegExp('(?:^|[^а-я])нас\\s+'+n+'(?:$|[^а-я0-9])','iu'));
 if(!('family' in out)&&family)out.family=toN(family[1]);
 if(/(?:^|[^0-9])(?:[2-9]|1[0-9])[-– ]?этажн/i.test(s))out.unsupportedFloor=true;
 return out;
}
function valid(k,v){return k==='utility'||k==='allowRotation'?typeof v==='boolean':k==='width'||k==='depth'?Number.isFinite(v)&&v>=1&&v<=100:Boolean(limits[k]&&(k==='area'?Number.isFinite(v):Number.isInteger(v))&&v>=limits[k][0]&&v<=limits[k][1]);}
function nextQuestion(p,skipFamily=false){return prompts.find(([k])=>!(skipFamily&&k==='family')&&!valid(k,p[k]))||null;}
function minArea(p){const e=typeof module!=='undefined'&&module.exports?require('./engine.js').minimumConceptArea:minimumConceptArea;return e(p);}
function planActions(p){
 const labels=[],up=[90,120,150,180,210,240].find(a=>a>p.area);
 if(up)labels.push('Увеличить до '+up+' м²');
 labels.push(p.utility?'Убрать котельную':'Добавить котельную','Начать заново');
 return labels;
}
if(typeof module!=='undefined')module.exports={parse,parseBriefDescription,valid,nextQuestion,minArea,planActions};
