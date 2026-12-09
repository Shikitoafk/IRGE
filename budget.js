'use strict';
const IRGEBudget=(()=>{
 const key='irge-private-budget-v1',scopes=['shell','warm-shell','turnkey'],materials=['brick','gasblock','block','frame','other'];
 const labels=Object.freeze({shell:'Коробка', 'warm-shell':'Тёплый контур',turnkey:'Под ключ по вашей смете',brick:'Кирпич',gasblock:'Газоблок',block:'Другие блоки',frame:'Каркас',other:'Другой или смешанный'});
 const blank=()=>({ceiling:null,city:'',scope:'',material:'',materialsLow:null,materialsHigh:null,laborLow:null,laborHigh:null});
 const rateKeys=['materialsLow','materialsHigh','laborLow','laborHigh'];
 function field(v,limit){
  if(v===null||v===undefined||v==='')return null;
  if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+$/.test(v.trim())))throw Error('Введите положительные целые суммы в тенге.');
  const n=Number(v);if(!Number.isSafeInteger(n)||n<1||n>limit)throw Error('Сумма вне диапазона калькулятора.');return n;
 }
 function normalize(raw={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Некорректные данные бюджета.');
  const data=blank();
  data.ceiling=field(raw.ceiling,1e11);
  if(raw.city!=null&&typeof raw.city!=='string')throw Error('Укажите город текстом.');
  data.city=(raw.city||'').trim().replace(/\s+/g,' ');
  if(data.city.length>80||/[\u0000-\u001f]/.test(data.city))throw Error('Укажите город или регион (до 80 символов).');
  for(const [name,values] of [['scope',scopes],['material',materials]]){
   if(raw[name]!=null&&raw[name]!==''&&!values.includes(raw[name]))throw Error('Выберите состав работ и тип стен из списка.');
   data[name]=raw[name]||'';
  }
  for(const k of rateKeys)data[k]=field(raw[k],1e8);
  for(const pair of [['materialsLow','materialsHigh'],['laborLow','laborHigh']])if(pair.every(k=>data[k]!==null)&&data[pair[0]]>data[pair[1]])throw Error('Нижняя ставка не может быть больше верхней.');
  return data;
 }
 function quantities(p){
  if(!p||![p.width,p.depth,p.height].every(n=>Number.isFinite(n)&&n>0)||p.width>100||p.depth>100||p.height>10)return null;
  const footprint=p.width*p.depth,perimeter=2*(p.width+p.depth);
  if(!Number.isFinite(p.area)||Math.abs(p.area-footprint)>.005)return null;
  return {footprint,perimeter,height:p.height,grossFacade:perimeter*p.height};
 }
 function estimate(raw,p,currency='KZT'){
  const data=normalize(raw),q=quantities(p);
  if(!q)return {status:'no-plan',q};
  if(!data.city||!data.scope||!data.material||rateKeys.some(k=>data[k]===null))return {status:'no-rates',q};
  const area=rateArea(q,currency);
  const range=(low,high)=>[low*area,high*area];
  const materials=range(data.materialsLow,data.materialsHigh),labor=range(data.laborLow,data.laborHigh);
  const total=[materials[0]+labor[0],materials[1]+labor[1]], ceiling=data.ceiling;
  const within=ceiling===null?'no-ceiling':ceiling>=total[1]-1e-6?'within':ceiling<total[0]-1e-6?'over':'overlap';
  return {status:'quoted',q,materials,labor,total,ceiling,within};
 }
 function load(storage){
  try{const value=storage?.getItem(key);if(typeof value!=='string'||value.length>2048)return blank();
   const r=JSON.parse(value);return r?.v===1?normalize(r.data):blank();}catch{return blank();}
 }
 function save(storage,raw){
  const data=normalize(raw);try{if(!storage)return false;storage.setItem(key,JSON.stringify({v:1,data}));return true;}catch{return false;}
 }
 function clear(storage){try{if(!storage)return false;storage.removeItem(key);return true;}catch{return false;}}
 const rateArea=(q,currency)=>currency==='USD'?q.footprint/(.3048**2):q.footprint;
 function areaEstimate(rate,plan,currency='KZT'){
  const q=quantities(plan);
  return q&&Number.isSafeInteger(rate)&&rate>0&&rate<=1e8?Math.round(rate*rateArea(q,currency)):null;
 }
 function astanaReference(data){return /^(астана|astana)$/iu.test(data.city)&&data.scope==='warm-shell'&&['brick','gasblock'].includes(data.material);}
 return Object.freeze({key,rateKeys:Object.freeze(rateKeys),labels,blank,normalize,quantities,estimate,areaEstimate,load,save,clear,astanaReference});
})();
if(typeof module!=='undefined')module.exports=IRGEBudget;
