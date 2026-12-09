'use strict';
const $=x=>document.getElementById(x), canvas=$('view'), ctx=canvas.getContext('2d');
let matchRows=[],matchHouseJobs=[],matchOfferKey=null,matchRequestId=null,preferLive=false;
let options=[],selected=0,mode='3d',roof=false,yaw=-2.38,elevation=.67,zoom=1,active=null;
const fmt=(v)=>new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(v);
const displayArea=v=>globalThis.IRGELocale?.area(v)??fmt(v)+' м²';
const displayLength=v=>globalThis.IRGELocale?.length(v)??fmt(v)+' м';
const displayDimensions=(w,d)=>globalThis.IRGELocale?.dimensions(w,d)??fmt(w)+' × '+fmt(d)+' м';
const activePbrVersions=new Map();
const pbrVersionKey=(key,id,hash)=>JSON.stringify([key,id,hash]);
async function confirmPbrVersion(key,id,hash,result,expected){
 const parts=['model','roof','illumination'].map(role=>result.asset?.[role]?.sha256);
 if(!parts.every(value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)))return false;
 const input=new TextEncoder().encode(JSON.stringify(['irge.pbr-bundle/1',hash,...parts]));
 const computed=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',input)),byte=>byte.toString(16).padStart(2,'0')).join('');
 const token=pbrVersionKey(key,id,hash),prior=activePbrVersions.get(token);
 if(result.assetVersion!==computed||(expected&&computed!==expected)||(prior&&computed!==prior))return false;
 activePbrVersions.set(token,computed);
 return true;
}
function brief(){return {area:Number($('area').value),bed:Number($('bed').value),bath:Number($('bath').value),utility:$('utility').checked};}
function choose(v){
 selected=v;preferLive=Boolean(document.documentElement.dataset.resultViews);
 document.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.v===v)));
 render();
 if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>{
  if(selected!==v)return;
  const rail=$('variants'), card=rail.querySelector('[aria-pressed="true"]');
  if(!card||rail.scrollWidth<=rail.clientWidth)return;
  const range=rail.getBoundingClientRect(), pos=card.getBoundingClientRect();
  if(pos.left<range.left||pos.right>range.right)rail.scrollLeft+=pos.left-range.left-2;
 });
}
function regenerate(preferred=0){
 try{const p=[0,1,2].map(i=>generate(brief(),i));if(p.some(x=>audit(x).length))throw Error('Не удалось собрать непротиворечивый план.');options=p;matchRows=[];matchHouseJobs=[];matchOfferKey=null;matchRequestId=null;renderAlternatives();$('error').textContent='';choose([0,1,2].includes(preferred)?preferred:0);}
 catch(e){$('error').textContent=e.message;}
}
function applyMatch(match,preferred){
 if(!match?.plans?.length)return false;
 options=match.plans;matchRows=match.rows||[];matchHouseJobs=Array.isArray(match.houseJobs)?match.houseJobs:[];
 matchOfferKey=match.key??null;matchRequestId=match.requestId??null;renderAlternatives();
 choose(Math.max(0,Math.min(options.length-1,preferred)));
 return true;
}
function matchedVisual(){return matchRows[selected]?.id==='irge-p1-120-3-2-n-1';}
const fn=(x)=>x.toFixed(2);
function renderAlternatives(){
 const group=$('variants');group.dataset.count=options.length;
 const maxW=Math.max(...options.map(p=>p.width)),maxD=Math.max(...options.map(p=>p.depth));
 const livingAreas=options.map(p=>p.rooms.find(r=>r.t==='living').area);
 $('compareOpen').hidden=options.length<2;
 for(const b of document.querySelectorAll('[data-v]')){
  const i=Number(b.dataset.v),p=options[i],l=livingAreas[i];
  b.hidden=!p;if(!p)continue;
  const name=b.querySelector('strong');if(name)name.textContent=variantName(i);
  const beds=p.rooms.filter(r=>r.t==='bed');
  b.querySelector('.mini-plan').innerHTML=planThumbnail(p,maxW,maxD,122,94);
  b.querySelector('.variant-measures').textContent=displayDimensions(p.width,p.depth);
  const together=beds.length>1&&beds.every(r=>r.x===beds[0].x);
  const largest=l===Math.max(...livingAreas)&&Math.max(...livingAreas)-Math.min(...livingAreas)>=1;
  const row=matchRows[i],source=b.querySelector('.variant-source');
  if(source)source.textContent=['learned','procedural'].includes(row?.generation?.kind)?'По вашему запросу':
   /^house-[a-f0-9]{64}$/.test(row?.id||'')?'Детальный 3D':'';
  b.querySelector('.variant-benefit').textContent=p.layout==='cross-hall'?'Спальни отдельной зоной':largest||!together?'Гостиная '+displayArea(l):'Спальни рядом';
 }
}
function variantName(i){if(matchRows[i]?.source==='film')return 'План из ролика';return matchRows.length?'Вариант '+(i+1):['Компактный','Широкий','Вытянутый'][i]||'Вариант '+(i+1);}
function planThumbnail(p,maxW,maxD,w=104,h=62,withLabels=false){
 const scale=Math.min((w-14)/maxW,(h-14)/maxD),sx=(w-p.width*scale)/2,sy=(h-p.depth*scale)/2;
 const marks=p.rooms.map(r=>'<rect x="'+fn(sx+r.x*scale)+'" y="'+fn(sy+r.y*scale)+'" width="'+fn(r.w*scale)+'" height="'+fn(r.d*scale)+'" fill="'+r.color+'" stroke="#6c6357" stroke-width=".65"/>').join('');
 const doors=p.openings.map(o=>{
  const path=o.axis==='x'?'M'+fn(sx+o.from*scale)+' '+fn(sy+o.fixed*scale)+'H'+fn(sx+o.to*scale):'M'+fn(sx+o.fixed*scale)+' '+fn(sy+o.from*scale)+'V'+fn(sy+o.to*scale);
  return '<path d="'+path+'" stroke="#fffcf5" stroke-width="'+(o.kind==='entrance'?2.4:1.6)+'"/>';
 }).join('');
 const names={living:'Гостиная',kitchen:'Кухня',bed:'Сп.'};
 const labels=withLabels?p.rooms.filter(r=>names[r.t]&&r.w*scale>28&&r.d*scale>18).map(r=>
  '<text x="'+fn(sx+(r.x+r.w/2)*scale)+'" y="'+fn(sy+(r.y+r.d/2)*scale)+'">'+names[r.t]+(r.t==='bed'?' '+(r.n.match(/\d+$/)?.[0]||''):'')+'</text>'
 ).join(''):'';
 return '<svg viewBox="0 0 '+w+' '+h+'" aria-hidden="true" focusable="false">'+marks+doors+labels+'</svg>';
}
(function setupCompare(){
 const dialog=$('compareDialog'),left=$('pairLeft'),right=$('pairRight');
 const m2=displayArea,byType=(p,t)=>p.rooms.filter(r=>r.t===t).map(r=>r.area);
 const least=(p,t)=>{const a=byType(p,t);return a.length?m2(Math.min(...a)):'—';};
 const rows=[
  ['Габариты',p=>displayDimensions(p.width,p.depth)],
  ['Площадь по контуру',p=>m2(p.width*p.depth)],
  ['Гостиная',p=>least(p,'living')],
  ['Кухня',p=>least(p,'kitchen')],
  ['Меньшая спальня',p=>least(p,'bed')],
  ['Санузлы, площади',p=>byType(p,'bath').map(m2).join(' / ')||'—'],
  ['Прихожая и коридор',p=>m2(byType(p,'hall').reduce((a,b)=>a+b,0))]
 ];
 let indices=[0,1],budgetData=null,offerRate=null,offerCurrency='KZT',pairMode='plan';
 const pairModes=$('pairViewModes');
 const budgetMoney=new Intl.NumberFormat('ru-KZ',{maximumFractionDigits:0});
 const cash=(n,currency='KZT')=>globalThis.IRGELocale?.money(n,currency)??budgetMoney.format(n)+' ₸';
 const budgetFit={within:'В пределах лимита',overlap:'Может выйти за лимит',over:'Выше лимита'};
 document.addEventListener('irge:budget-change',e=>{
  budgetData=e.detail;
  if(dialog.open)drawPair();
 });
 document.addEventListener('irge:offer-budget',e=>{offerRate=e.detail.rate;offerCurrency=e.detail.currency;});
 function drawPairBudget(a,b){
  const block=$('pairBudget'), summary=$('pairBudgetSummary'), values=$('pairBudgetValues'), cap=$('pairBudgetCap');
  const currency=budgetData?.currency??'KZT';
  const quote=!document.documentElement.dataset.offerPreview&&budgetData?[a,b].map(p=>IRGEBudget.estimate(budgetData,p,currency)):null;
  block.hidden=!quote?.every(e=>e.status==='quoted');
  summary.replaceChildren();values.replaceChildren();cap.textContent='';
  if(block.hidden)return;
  const amounts=quote.map(e=>e.total.map((n,i)=>i?Math.ceil(n-1e-6):Math.floor(n+1e-6)));
  const same=amounts[0].every((v,i)=>v===amounts[1][i])&&quote[0].within===quote[1].within;
  const item=(place,i)=>{
   const amount=document.createElement('strong');amount.textContent=amounts[i].map(n=>cash(n,currency)).join(' – ');
   place.append(amount);
   const label=budgetFit[quote[i].within];if(!label)return;
   const tag=document.createElement('span');tag.className='pair-budget-fit';tag.dataset.fit=quote[i].within;tag.textContent=label;place.append(tag);
  };
  if(same){item(summary,0);cap.textContent='Для обоих планов. ';}
  else for(const i of [0,1]){const part=document.createElement('div'),name=document.createElement('span');name.textContent=variantName(indices[i]);part.append(name);item(part,i);values.append(part);}
  const ui=globalThis.IRGELocale;
  cap.textContent+=(quote[0].ceiling===null?'':(ui?.t('Лимит: ','Budget limit: ')??'Лимит: ')+cash(quote[0].ceiling,currency)+'. ')+
   (ui?.t('По площади планов и вашим ставкам. Не смета.','Preliminary estimate based on the footprints and your local rates.')??'По площади планов и вашим ставкам. Не смета.');
  summary.hidden=!same;values.hidden=same;
 }
 function compareMedia(){
  const [a,b]=indices.map(i=>options[i]);
  const maxW=Math.max(a.width,b.width),maxD=Math.max(a.depth,b.depth);
  const media=$('pairPlans');
  $('pairViewHint').textContent=pairMode==='plan'?'Планы в одном масштабе':pairMode==='exterior'?'Фасады выбранных домов':'Гостиные выбранных домов';
  if(pairMode==='plan'||pairModes.hidden){
   media.innerHTML=planThumbnail(a,maxW,maxD,160,146,true)+planThumbnail(b,maxW,maxD,160,146,true);return;
  }
  media.replaceChildren(...indices.map((index,i)=>{
   const {src,label}=window.IRGEOfferGallery.pair(index,pairMode);
   const figure=document.createElement('figure'),caption=document.createElement('figcaption');
   if(src){const photo=document.createElement('img');photo.src=src;photo.alt=label+' · '+variantName(index);figure.append(photo);}
   else figure.className='pair-image-placeholder';
   caption.textContent=label;figure.append(caption);return figure;
  }));
 }
 pairModes.onclick=event=>{
  const button=event.target.closest('[data-preview]');if(!button)return;
  pairMode=button.dataset.preview;
  for(const item of pairModes.children)item.setAttribute('aria-pressed',String(item===button));
  compareMedia();
 };
 document.addEventListener('irge:offer-image',()=>{if(dialog.open&&!pairModes.hidden&&pairMode!=='plan')compareMedia();});
 function drawPair(){
  const [a,b]=indices.map(i=>options[i]);
  compareMedia();
  for(const [position,select] of [[0,left],[1,right]]){
   select.value=String(indices[position]);
   for(const item of select.options)item.disabled=Number(item.value)===indices[1-position];
  }
  const names=indices.map(variantName);
  $('pairLeftHead').textContent=names[0];$('pairRightHead').textContent=names[1];
  const estimate=plan=>{const total=IRGEBudget.areaEstimate(offerRate,plan,offerCurrency);return total===null?'Ставка не указана':'≈ '+cash(total,offerCurrency);};
  const comparison=document.documentElement.dataset.offerPreview?[...rows,['По вашей ставке',estimate]]:rows;
  $('pairStats').replaceChildren(...comparison.map(([label,get])=>{
   const tr=document.createElement('tr'),values=[label,get(a),get(b)];tr.dataset.different=String(values[1]!==values[2]);
   for(const [i,v] of values.entries()){const cell=document.createElement(i?'td':'th');if(!i)cell.scope='row';cell.textContent=v;tr.append(cell);}
   return tr;
  }));
  drawPairBudget(a,b);
  filterPair();
  [$('pairUseLeft'),$('pairUseRight')].forEach((btn,i)=>{
   btn.textContent=(document.documentElement.dataset.offerPreview?'К варианту ':'Выбрать вариант ')+(indices[i]+1);
   btn.setAttribute('aria-label','Открыть: '+names[i]);
  });
 }
 function filterPair(){
  const list=Array.from($('pairStats').rows),active=$('pairDiff').checked;
  list.forEach(row=>row.hidden=active&&row.dataset.different==='false');
  $('pairEqual').hidden=!active||list.some(row=>!row.hidden);
 }
 $('pairDiff').onchange=filterPair;
 function openPair(){ $('pairDiff').checked=false;
  if(options.length<2)return;
  pairModes.hidden=!document.documentElement.dataset.offerPreview;
  $('pairTitle').textContent=pairModes.hidden?'Сравнение планировок':'Сравнение домов';
  pairMode=pairModes.hidden?'plan':window.IRGEOfferGallery.mode();
  for(const button of pairModes.children)button.setAttribute('aria-pressed',String(button.dataset.preview===pairMode));
  indices=[selected,(selected+1)%options.length];
  for(const select of [left,right])select.replaceChildren(...options.map((_,i)=>new Option(variantName(i),String(i))));
  drawPair();dialog.showModal();
 }
 function use(i){
  if(document.documentElement.dataset.offerPreview){
   dialog.close();document.dispatchEvent(new CustomEvent('irge:offer-card',{detail:indices[i]}));return;
  }
  stopReveal();mode='2d';choose(indices[i]);document.dispatchEvent(new Event('irge:variant-selected'));dialog.close();
  document.dispatchEvent(new Event('irge:workspace-plan'));
  const chosen=document.querySelector('[data-v="'+selected+'"]');chosen.focus({preventScroll:true});
  chosen.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 [$('pairUseLeft'),$('pairUseRight')].forEach((btn,i)=>{btn.onclick=()=>use(i);});
 left.onchange=()=>{indices[0]=Number(left.value);drawPair();};
 right.onchange=()=>{indices[1]=Number(right.value);drawPair();};
 $('compareOpen').onclick=openPair;
})();
function planFurniture(r,x,y,w,d){
 const icon={
  living:'<rect x="6" y="2" width="27" height="13" rx="3"/><path d="M10 7h19v6M11 3v4m17-4v4"/><rect x="15" y="20" width="12" height="6" rx="2"/><path d="M7 31h25m-21-2h17"/>',
  bed:'<rect x="11" y="3" width="20" height="27" rx="2"/><rect x="13" y="6" width="7" height="7" rx="1"/><rect x="22" y="6" width="7" height="7" rx="1"/><path d="M11 16h20M34 3h5v6h-5zM3 3h5v6H3z"/>',
  kitchen:'<path d="M3 4h33v7H10v17H3z"/><circle cx="18" cy="7.5" r="1.5"/><circle cx="23" cy="7.5" r="1.5"/><rect x="4.5" y="15" width="4" height="6" rx="1"/><rect x="19" y="17" width="16" height="10" rx="2"/><path d="M22 15v-2h9v2m-9 14v2h9v-2"/>',
  bath:(r.n==='Гостевой санузел'?'':'<rect x="4" y="3" width="14" height="24" rx="4"/><rect x="7" y="7" width="8" height="16" rx="3"/>')+'<rect x="25" y="3" width="8" height="5" rx="1"/><ellipse cx="29" cy="12" rx="4" ry="5"/><rect x="24" y="21" width="11" height="7" rx="2"/>',
  utility:'<rect x="6" y="5" width="13" height="19" rx="2"/><circle cx="12.5" cy="15" r="4"/><rect x="24" y="5" width="11" height="12" rx="1"/><path d="M25 20h10m-10 4h10"/>'
 }[r.t];
 if(!icon||w<90||d<65)return '';
 const k=Math.min(w/64,d/82,1.65);
 return '<g aria-hidden="true" transform="translate('+fn(x+w/2-21*k)+' '+fn(y+d*.12)+') scale('+fn(k)+')" fill="none" stroke="#2f2c24" stroke-width="1" opacity=".34">'+icon+'</g>';
}
function svg(p,hero=false,screen=false){
 const tr=value=>globalThis.IRGELocale?.translate(value)??value;
 const M=screen?39:hero?44:55,S=Math.min(46,650/Math.max(p.width,p.depth)),w=p.width*S,d=p.depth*S;
 const X=x=>fn(M+x*S),Y=y=>fn(M+y*S);
 let t='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+fn(w+2*M)+' '+fn(d+2*M+(hero?0:screen?12:24))+'" role="img" aria-label="'+tr('2D концепция дома')+'">';
 if(!hero&&!screen)t+='<rect width="100%" height="100%" fill="#f7f8f4"/>';
 t+='<g font-family="Arial, sans-serif" fill="#172e29" text-anchor="middle">';
 if(!hero&&!screen)t+='<text x="'+X(p.width/2)+'" y="26" font-size="15" font-weight="700">IRGE · '+displayDimensions(p.width,p.depth)+'</text>';
 for(const r of p.rooms){
  t+='<rect x="'+X(r.x)+'" y="'+Y(r.y)+'" width="'+fn(r.w*S)+'" height="'+fn(r.d*S)+'" fill="'+r.color+'" stroke="'+((hero||screen)?'#33372e':'#6c6357')+'" stroke-width="'+((hero||screen)?'3':'2')+'"/>';
  t+=planFurniture(r,+X(r.x),+Y(r.y),r.w*S,r.d*S);
  const x=X(r.x+r.w/2),y=Y(r.y+r.d*(r.w*S>=90&&r.d*S>=65?.70:.5)),tiny=r.d*S<45,label=tr(r.n);
  if(r.t==='hall'&&p.layout==='cross-hall'){const cy=Y(r.y+r.d/2);t+='<text x="'+x+'" y="'+cy+'" font-size="'+(r.w>3?screen?16:12:screen?12:9)+'"'+(r.w<=3?' transform="rotate(-90 '+x+' '+cy+')"':'')+' font-weight="700">'+label+' · '+displayArea(r.area)+'</text>';}
  else if(r.t==='hall'){const cy=Y(r.y+r.d/2);t+='<text x="'+x+'" y="'+cy+'" transform="rotate(-90 '+x+' '+cy+')" font-size="'+(screen?15:13)+'" font-weight="700">'+tr('Коридор')+' · '+displayArea(r.area)+'</text>';}
  else if(screen){
   const lines=r.t==='bath'&&r.w*S<125?label.split(' '):[label];
   const longest=Math.max(...lines.map(line=>line.length));
   const size=Math.max(9,Math.min(18,(r.w*S-8)/(longest*.58+1)));
   const height=r.d*S,labelY=Number(Y(r.y+r.d*(r.w*S>=90&&height>=95?.65:.48)));
   const firstY=labelY-(lines.length-1)*size/2-(tiny?0:6);
   t+=lines.map((line,i)=>'<text x="'+x+'" y="'+fn(firstY+i*size)+'" font-size="'+fn(size)+'" font-weight="700">'+line+'</text>').join('');
   if(!tiny){
    const area=displayArea(r.area),measure=displayDimensions(r.w,r.d);
    const separate=height>=78;
    const detailY=firstY+(lines.length-1)*size+15;
    const caption=separate?area:area+' · '+measure;
    const captionSize=Math.max(8,Math.min(14,(r.w*S-8)/(caption.length*.56)));
    t+='<text x="'+x+'" y="'+fn(detailY)+'" font-size="'+fn(captionSize)+'">'+caption+'</text>';
    if(separate)t+='<text x="'+x+'" y="'+fn(detailY+15)+'" font-size="12" fill="#4d6156">'+measure+'</text>';
   }
  }
  else{const size=Math.max(9,Math.min(15,r.w*S/(label.length*.57+1)));t+='<text x="'+x+'" y="'+fn(Number(y)-(tiny?0:3))+'" font-size="'+size+'" font-weight="700">'+label+'</text>';if(!tiny)t+='<text x="'+x+'" y="'+fn(Number(y)+14)+'" font-size="11">'+displayArea(r.area)+(hero?'':' · '+displayDimensions(r.w,r.d))+'</text>';}
 }
 for(const op of p.openings){
  const path=op.axis==='x'?'M'+X(op.from)+' '+Y(op.fixed)+'H'+X(op.to):'M'+X(op.fixed)+' '+Y(op.from)+'V'+Y(op.to);
  t+='<path d="'+path+'" stroke="'+(hero?'#faf8f3':op.kind==='entrance'?'#f7f8f4':'#fffaf3')+'" stroke-width="5"/>';
  if(!hero&&!screen&&op.kind==='entrance')t+='<text x="'+X((op.from+op.to)/2)+'" y="44" font-size="11">'+tr('Вход')+'</text>';
 }
 if(!hero)for(const b of mesh(p,false).filter(b=>b.name==='window-glass')){
  if(b.w>b.d){const y=Y(b.y+b.d/2);t+='<path d="M'+X(b.x)+' '+y+'H'+X(b.x+b.w)+'" stroke="#568381" stroke-width="5"/>';continue;}
  const x=X(b.x+b.w/2);t+='<path d="M'+x+' '+Y(b.y)+'V'+Y(b.y+b.d)+'" stroke="#568381" stroke-width="5"/>';
 }
 if(hero||screen){
  const xd=fn(M+w+19),ym=fn(M+d/2),yt=Y(0),yb=Y(p.depth);
  t+='<path d="M'+xd+' '+yt+'V'+yb+'" stroke="#6e6556" stroke-width="1.5"/>';
  for(const yy of [yt,yb])t+='<path d="M'+fn(M+w+12)+' '+yy+'h14" stroke="#6e6556" stroke-width="1.5"/>';
  t+='<g transform="translate('+xd+' '+ym+') rotate(-90)"><rect x="-38" y="-9" width="76" height="18" fill="#faf8f3"/><text y="5" font-size="15" font-weight="700">'+displayLength(p.depth)+'</text></g>';
  const inDoor=p.openings.find(o=>o.kind==='entrance');
  if(inDoor){const ix=X((inDoor.from+inDoor.to)/2),iy=Y(inDoor.fixed);t+='<path d="M'+ix+' '+fn(Number(iy)-7)+'l-5 -8h10z" fill="#9d3813"/><text x="'+ix+'" y="'+fn(Number(iy)-21)+'" font-size="13" font-weight="700">'+tr('Вход')+'</text>';}
  const xm=X(p.width/2),y=fn(M+d+17),xr=X(p.width),xl=X(0);
  t+='<path d="M'+xl+' '+y+'H'+xr+'" fill="none" stroke="#5d5549" stroke-width="1.5"/>';
  for(const xx of [xl,xr])t+='<path d="M'+xx+' '+fn(M+d+10)+'v14" stroke="#5d5549" stroke-width="1.5"/>';
  t+='<rect x="'+fn(Number(xm)-38)+'" y="'+fn(M+d+7)+'" width="76" height="20" fill="#faf8f3"/><text x="'+xm+'" y="'+fn(M+d+22)+'" font-size="16" font-weight="700">'+displayLength(p.width)+'</text>';
 }else t+='<text x="'+X(p.width/2)+'" y="'+fn(d+2*M)+'" font-size="11" fill="#52695f">'+tr('Эскиз. Не для строительства.')+'</text>';
 return t+'</g></svg>';
}
let revealTimer=0,revealFrame=0;
function stopReveal(){
 clearTimeout(revealTimer);cancelAnimationFrame(revealFrame);revealTimer=revealFrame=0;
 $('plan').classList.remove('assemble');canvas.classList.remove('lift');
}
function selectMode(next){stopReveal();mode=next;preferLive=Boolean(document.documentElement.dataset.resultViews);render();}
function setRoof(visible){
 roof=visible;
 $('roof').setAttribute('aria-pressed',String(roof));
 $('roof').textContent=roof?'Скрыть крышу':'Показать крышу';
}
function revealPlan(){
 stopReveal();
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){selectMode('3d');return;}
 mode='2d';render();$('plan').classList.add('assemble');
 revealTimer=setTimeout(()=>{
  if($('drawing').hidden||$('workspace').hidden)return stopReveal();
  yaw=0;elevation=1.50;zoom=1;mode='3d';render();canvas.classList.add('lift');
  const start=performance.now();
  function tick(now){
   const t=Math.min(1,(now-start)/620),q=1-Math.pow(1-t,3);
   yaw=.76*q;elevation=1.50-(1.50-.67)*q;
   if(options.length)draw(options[selected]);
   if(t<1)revealFrame=requestAnimationFrame(tick);else stopReveal();
  }
  revealFrame=requestAnimationFrame(tick);
 },480);
}
const normals=[[0,0,-1],[0,0,1],[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]];
function shade(hex,k){return '#'+[1,3,5].map(i=>Math.min(255,Math.round(parseInt(hex.slice(i,i+2),16)*k)).toString(16).padStart(2,'0')).join('');}
function draw(p,canvasOverride=canvas, scene=null){
 const canvas=canvasOverride,ctx=canvas.getContext("2d");
 if(!ctx || !canvas.clientWidth || !canvas.clientHeight)return;
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const a=scene?.angle??yaw,el=scene?.tilt??elevation;
 const c=Math.cos(a),s=Math.sin(a),ce=Math.cos(el),se=Math.sin(el);
 const diagonal=scene?.referenceDiagonal??Math.hypot(p.width,p.depth),referenceHeight=scene?.referenceHeight??p.height;
 const sc=Math.min(w/(diagonal*1.13),h/(diagonal*.76+referenceHeight))*(scene?.scale??zoom);
 const u=(x,y,z)=>{x-=p.width/2;y-=p.depth/2;const dep=x*s+y*c;return [(scene?scene.x*w:w/2)+(x*c-y*s)*sc,(scene?scene.y*h:h*.535)+(dep*se-z*ce)*sc,dep*ce+z*se];};
 if(!scene){ctx.lineWidth=.7;ctx.strokeStyle='#d3b98432';
 const mx=Math.ceil(p.width+2),my=Math.ceil(p.depth+2);
 ctx.beginPath();for(let i=-2;i<=mx;i++){const a=u(i,-2,-.26),b=u(i,my,-.26);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}
 for(let j=-2;j<=my;j++){const a=u(-2,j,-.26),b=u(mx,j,-.26);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}ctx.stroke();}
 if(scene){ctx.save();ctx.translate(scene.x*w,scene.y*h);ctx.scale(1,.26);ctx.filter='blur(10px)';ctx.beginPath();ctx.ellipse(0,0,p.width*sc*.52,p.depth*sc*.42,0,0,2*Math.PI);ctx.fillStyle='#211d1670';ctx.fill();ctx.restore();}
 const polys=[],parts=mesh(p,scene?true:roof);
 if(scene)parts.push(...exteriorDetail(p));else if(!roof)parts.push(...roomFixtures(p));
 for(const b of parts){const ps=vertices(b).map(v=>u(...v));
 for(let i=0;i<faces.length;i++){if(b.name==="foundation"&&i===1)continue;const [nx,ny,nz]=normals[i];if(nx*s*ce+ny*c*ce+nz*se<.00001)continue;
  const v=faces[i].map(j=>ps[j]);const col=scene&&b.name.includes('roof')?'#434742':b.color;polys.push({v,z:v.reduce((z,a)=>z+a[2],0)/4,cover:scene&&b.name.includes('roof')?1:0,color:shade(col,[.69,1,.78,.92,.84,.89][i])});}}
 polys.sort((a,b)=>a.cover-b.cover||a.z-b.z);ctx.lineWidth=scene?.33:.55;ctx.strokeStyle=scene?'#30261a42':'#211d1677';
 for(const o of polys){ctx.beginPath();ctx.moveTo(o.v[0][0],o.v[0][1]);for(const [x,y] of o.v.slice(1))ctx.lineTo(x,y);ctx.closePath();ctx.fillStyle=o.color;ctx.fill();ctx.stroke();}
}
function render(){
 const p=options[selected];if(!p)return;
 const beds=p.rooms.filter(r=>r.t==='bed'),baths=p.rooms.filter(r=>r.t==='bath');
 const living=p.rooms.find(r=>r.t==='living'),small=p.rooms.some(r=>r.t!=='hall'&&(r.d<1.35||r.w<1.35));
 $('chosenPlanIndex').textContent=variantName(selected);
 $('chosenPlanTitle').textContent=p.layout==='cross-hall'?'Спальни отдельной зоной':living?'Гостиная '+displayArea(living.area):'Выбранный эскиз';
 const notes=document.documentElement.dataset.workspaceTools?[]:[beds.length+' '+(beds.length===1?'спальня':beds.length<5?'спальни':'спален'),baths.length+' '+(baths.length===1?'санузел':'санузла')];
 if(p.layout==='cross-hall')notes.push('Спальни доступны из прихожей, минуя гостиную.');
 if(small)notes.push('Проверьте узкие помещения на плане.');
 $('chosenPlanNote').textContent=notes.join(' · ');
 $('summary').innerHTML='<div><dt>Площадь по контуру</dt><dd>'+displayArea(p.area)+'</dd></div><div><dt>Габариты дома</dt><dd>'+displayDimensions(p.width,p.depth)+'</dd></div>';
 const real=mode==='3d'&&matchedVisual()&&!preferLive;
 $('viewReal').hidden=!real;
 $('viewSwitch').hidden=mode!=='3d'||!matchedVisual();
 $('viewSwitch').textContent=real?'Интерактивная модель':'Реалистичный фасад';
 $('plan').hidden=mode!=='2d';canvas.hidden=mode!=='3d'||real;
 $('to2d').setAttribute('aria-pressed',String(mode==='2d'));$('to3d').setAttribute('aria-pressed',String(mode==='3d'));
 $('roof').disabled=mode==='2d'||real;$('reset').disabled=mode==='2d'||real;
 $('sceneLabel').textContent=(mode==='3d'?'Объём':'План')+(p.catalogueId?' · '+p.catalogueId:' · вариант '+(selected+1));canvas.parentElement.dataset.mode=real?'real':mode;
 $('legend').textContent=mode==='3d'?'Интерактивный эскиз · Потяните для вращения':'Белые разрывы отмечают проёмы';
 if(mode==='3d'){if(!real)draw(p);}else $('plan').innerHTML=svg(p,false,Boolean(document.documentElement.dataset.resultViews));
 if(typeof CustomEvent==='function')document.dispatchEvent(new CustomEvent('irge:plan-rendered',{detail:{area:p.area,width:p.width,depth:p.depth,height:p.height}}));
}
function download(s,name,type){const u=URL.createObjectURL(new Blob([s],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
$('brief').addEventListener('submit',e=>{e.preventDefault();regenerate();});
for(const b of document.querySelectorAll('[data-v]'))b.onclick=()=>{stopReveal();choose(+b.dataset.v);document.dispatchEvent(new Event('irge:variant-selected'));};
$('to2d').onclick=()=>selectMode('2d');$('to3d').onclick=()=>selectMode('3d');$('viewSwitch').onclick=()=>{preferLive=!preferLive;render();};
$('roof').onclick=()=>{stopReveal();setRoof(!roof);render();};
$('reset').onclick=()=>{stopReveal();yaw=-2.38;elevation=.67;zoom=1;render();};
$('svg').onclick=()=>download(svg(options[selected]),'irge-'+(selected+1)+'.svg','image/svg+xml');
const roomLabel=room=>globalThis.IRGELocale?.translate(room.n)??room.n;
$('roomSchedule').onclick=()=>{const p=options[selected];if(p)download(IRGEPack.csv(p,globalThis.IRGELocale?.lang,roomLabel),'irge-rooms.csv','text/csv;charset=utf-8');};
const engineerDialog=$('engineerDialog');
let engineerSelection=null;
$('engineerPreview').onclick=()=>{
 const p=options[selected];if(!p||engineerDialog.open)return;
 engineerSelection={p,index:selected};
 $('engineerVariant').textContent=variantName(selected);
 $('engineerMetrics').textContent=displayArea(p.area)+' · '+displayDimensions(p.width,p.depth);
 $('engineerSketch').innerHTML=planThumbnail(p,p.width,p.depth,230,148);
 engineerDialog.showModal();
};
engineerDialog.addEventListener('close',()=>{if(!engineerDialog.open)engineerSelection=null;});
$('engineerPack').onclick=()=>{
 if(!engineerDialog.open||!engineerSelection)return;
 const {p,index}=engineerSelection;
 const files=IRGEPack.files(p,{drawing:svg(p),model:obj(p,false),language:globalThis.IRGELocale?.lang,roomName:roomLabel});
 download(IRGEPack.zip(files),'IRGE-plan-'+(index+1)+'-engineer.zip','application/zip');
};
$('obj').onclick=()=>download(obj(options[selected],roof),'irge-'+(selected+1)+'.obj','text/plain');
const lim=(x,a,b)=>Math.min(b,Math.max(a,x));
canvas.onpointerdown=e=>{stopReveal();active={x:e.clientX,y:e.clientY,id:e.pointerId};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!active||e.pointerId!==active.id)return;yaw+=(e.clientX-active.x)*.009;elevation=lim(elevation+(e.clientY-active.y)*.008,.22,1.38);active={x:e.clientX,y:e.clientY,id:e.pointerId};draw(options[selected]);};
canvas.onpointerup=canvas.onpointercancel=()=>active=null;
canvas.addEventListener('wheel',e=>{if(document.activeElement!==canvas&&!e.ctrlKey)return;e.preventDefault();stopReveal();zoom=lim(zoom*Math.exp(-e.deltaY*.001),.55,2.4);draw(options[selected]);},{passive:false});
canvas.onkeydown=e=>{const d=.08;switch(e.key){case 'ArrowLeft':yaw-=d;break;case 'ArrowRight':yaw+=d;break;case 'ArrowUp':elevation=lim(elevation+d,.22,1.38);break;case 'ArrowDown':elevation=lim(elevation-d,.22,1.38);break;case '+':case '=':zoom=lim(zoom*1.12,.55,2.4);break;case '-':zoom=lim(zoom/1.12,.55,2.4);break;default:return;}e.preventDefault();stopReveal();draw(options[selected]);};
if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(mode==='3d'&&options.length)draw(options[selected]);}).observe(canvas);
regenerate();

function setupResultViews(){
 if(!/^https?:$/.test(location.protocol)||new URLSearchParams(location.search).get('pitch')==='1')return;
 const stage=canvas.parentElement,shell=$('resultViewer'),header=$('explorerHeader'),surface=$('explorerSurface');
 const controls={plan:$('to2d'),exterior:$('to3d'),dollhouse:$('toDollhouse'),walk:$('toWalk'),fly:$('toFlight')};
 const full=$('fullScene'),close=$('closeScene'),planSurface=$('plan'),planTools=$('planTools'),planScale=$('planScale');
 const maxPlanZoom=2.5;
 let planZoom=1;
 function zoomPlan(next){
  const factor=next/planZoom;
  const x=(planSurface.scrollLeft+planSurface.clientWidth/2)*factor-planSurface.clientWidth/2;
  const y=(planSurface.scrollTop+planSurface.clientHeight/2)*factor-planSurface.clientHeight/2;
  planZoom=next;
  planSurface.style.setProperty('--plan-zoom',String(planZoom));
  planSurface.dataset.zoomed=String(next>1);
  if(next>1)planSurface.tabIndex=0;
  else planSurface.removeAttribute('tabindex');
  planSurface.scrollLeft=next>1?x:0;planSurface.scrollTop=next>1?y:0;
  planScale.textContent=Math.round(next*100)+'%';
  $('planZoomOut').disabled=planZoom<=1;
  $('planZoomIn').disabled=planZoom>=maxPlanZoom;
 }
 $('planZoomOut').onclick=()=>zoomPlan(Math.max(1,planZoom-.25));
 $('planZoomIn').onclick=()=>zoomPlan(Math.min(maxPlanZoom,planZoom+.25));
 const status=$('assetStatus'),fallback=$('technicalWalk'),retry=$('assetRetry'),tour=$('tourOpen'),entry=$('workspaceExplore');
 const quality=$('assetQuality'),assetVariants=document.documentElement.dataset.assetVariants==='enabled';
 const technicalView=$('technicalView');
 if(window.IRGEPremium){fallback.remove();technicalView.remove();quality.remove();}
 const loadingScreen=$('sceneLoading'),loadingMessage=$('sceneLoadingMessage'),loadingHint=$('sceneLoadingHint'),progressBar=$('sceneProgress');
 const loadingPhases={
  prepare:'Подготавливаем ваш виртуальный дом',
  model:'Загружаем архитектурную модель',
  materials:'Загружаем материалы и текстуры',
  lighting:'Подготавливаем освещение',
  final:'Ваш дом почти готов'
 };
 const generationStages={
  starting:'Подготавливаем сцену',modeling:'Собираем архитектурную модель',furnishing:'Расставляем мебель',
  baking:'Рассчитываем освещение',exporting:'Готовим прогулку',verifying:'Проверяем готовую модель'
 };
 const generationStates=new Set(['queued','running']);
 const offerStates={
  asset:'available',generation_queued:'queued',generation_running:'running',generation_failed:'generation-failed',
  generation_unavailable:'unavailable',generation_unsupported:'unsupported',generation_required:'pending'
 };
 const offerLabels={
  available:'3D готово',queued:'В очереди на 3D',running:'Готовим 3D',
  'generation-failed':'Сбой генерации','generation-error':'Уточняем статус 3D',
  unavailable:'3D временно недоступно',unsupported:'Нет детального 3D',pending:'3D ещё не запущено',missing:'Файлы 3D недоступны'
 };
 const technicalStates=new Set(['technical','pending','unsupported','unavailable','missing','error','failed','generation-failed','generation-error']);
 const coarse=window.matchMedia('(pointer: coarse)').matches;
 const walkHelp=coarse?'Потяните для обзора. Удерживайте стрелки для движения.':'Перетаскивание: обзор. WASD или стрелки: движение.';
 const flyHelp=coarse?'Стрелки: движение. + и −: высота.':'WASD: движение. Пробел и C: высота. Колесо: скорость.';
 let plan,offerKey,planId,binding,frame,viewer,viewerHost,lookup,load,timeout,view='exterior',state='technical',sentMode;
 let job,pollTimer,hasReference=false;
 let offerProgress;
 let epoch=0,previousFocus,referenceMode=false,progress={phase:'prepare'},waitHint,technicalAccepted=false;
 const modalExplorer=()=>shell.matches(':modal');
 const exploring=()=>modalExplorer()||shell.dataset.workspaceScene==='true';
 function showLoading(visible){
  if(visible&&loadingScreen.hidden){
   loadingHint.hidden=true;
   waitHint=setTimeout(()=>{loadingHint.hidden=false;},9000);
  }else if(!visible)clearTimeout(waitHint);
  loadingScreen.hidden=!visible;
  if(!visible)return;
  const generating=generationStates.has(state);
  const text=generating?generationMessage():loadingPhases[progress.phase]??loadingPhases.prepare;
  if(loadingMessage.textContent!==text)loadingMessage.textContent=text;
  loadingScreen.dataset.phase=generating?state:progress.phase;
  loadingHint.textContent=generating?'Можно вернуться к плану. Подготовка модели продолжится.':'На медленном соединении это может занять чуть больше времени.';
  progressBar.setAttribute('aria-label',generating?'Подготовка 3D-модели':'Загрузка файлов 3D-сцены');
  if(!generating&&progress.phase==='model'&&Number.isFinite(progress.total)&&progress.total>0&&
     Number.isFinite(progress.loaded)&&progress.loaded>=0&&progress.loaded<=progress.total){
   progressBar.max=progress.total;progressBar.value=progress.loaded;
  }else progressBar.removeAttribute('value');
 }
 function generationMessage(){
  if(!job?.workerOnline)return 'Сервис генерации временно недоступен';
  if(state==='queued')return 'Ваш дом в очереди на подготовку';
  return Object.hasOwn(generationStages,job.stage)?generationStages[job.stage]:'Создаём детальную 3D-модель';
 }
 function showOfferProgress(batch){
  const count=$('offer3dCount');
  count.hidden=!batch?.entries.size;
  if(count.hidden)return;
  let ready=0;
  for(const [id,entry] of batch.entries){
   const index=matchRows.findIndex(row=>row.id===id);
   const label=$('variants').querySelector('[data-v="'+index+'"] .variant-source');
   const status=entry.job?.workerOnline===false&&generationStates.has(entry.state)?'unavailable':entry.state;
   const kind=matchRows[index]?.generation?.kind;
   const provenance=['learned','procedural'].includes(kind)?'По вашему запросу':'';
   const text=[provenance,offerLabels[status]].filter(Boolean).join(' · ');
   if(label&&label.textContent!==text)label.textContent=text;
   if(entry.state==='available')ready++;
  }
  const text='3D готово у '+ready+' из '+batch.entries.size+' вариантов';
  if(count.textContent!==text)count.textContent=text;
  document.dispatchEvent(new CustomEvent('irge:offer-progress',{detail:{key:batch.key,entries:batch.entries}}));
 }
 function stopOfferProgress(){
  clearTimeout(offerProgress?.timer);
  offerProgress?.request.abort();
  offerProgress=null;
  showOfferProgress(null);
 }
 function canPollOffer(entry){
  return entry.job&&(generationStates.has(entry.state)||entry.state==='generation-error'||
   entry.preview?.status==='pending'&&entry.preview.geometryHash===entry.hash);
 }
 function offerEntry(hash,state,source,job=null){
  return {hash,state,job,preview:source?.preview,assetVersion:source?.assetVersion};
 }
 function scheduleOfferProgress(batch){
  if(batch!==offerProgress||batch.polling||batch.timer||!Array.from(batch.entries.values()).some(canPollOffer))return;
  batch.timer=setTimeout(()=>pollOfferProgress(batch),2500);
 }
 async function pollOfferProgress(batch){
  batch.timer=null;
  if(batch!==offerProgress||batch.request.signal.aborted)return;
  batch.polling=true;
  const requests=Array.from(batch.entries).filter(([id,item])=>canPollOffer(item)&&
   !(id===planId&&batch.key===offerKey&&(pollTimer||lookup)));
  const signal=AbortSignal.any([batch.request.signal,AbortSignal.timeout(10000)]);
  const replies=await Promise.allSettled(requests.map(([,item])=>readJob(item.job,false,signal)));
  if(batch!==offerProgress||batch.request.signal.aborted)return;
  batch.polling=false;
  replies.forEach((response,index)=>{
   const [id,item]=requests[index];
   if(batch.entries.get(id)!==item)return;
   const result=response.status==='fulfilled'?response.value:{state:'generation-error'};
   const next=result.job??item.job;
   const nextState=result.state==='generated'?'available':result.state;
   batch.entries.set(id,offerEntry(item.hash,nextState,result.job,next));
  });
  showOfferProgress(batch);
  scheduleOfferProgress(batch);
 }
 async function trackOffer(key){
  if(!key||!matchHouseJobs.length){if(offerProgress)stopOfferProgress();return;}
  if(offerProgress?.rows===matchRows)return;
  stopOfferProgress();
  const batch={key,requestId:matchRequestId,rows:matchRows,entries:new Map(),request:new AbortController()};
  offerProgress=batch;
  const jobs=matchHouseJobs;
  const summaries=await Promise.all(batch.rows.slice(0,5).map(async(row)=>{
   const summary=jobs.find(item=>item?.planId===row.id);
   const state=summary&&Object.hasOwn(offerStates,summary.status)?offerStates[summary.status]:null;
   if(!state||!row.plan)return null;
   const hash=await IRGEPanoramaPlan.hash(row.plan);
   if(!hash||hash!==summary.geometryHash)return null;
   const result=summary.job?jobResult(summary.job,hash):{state};
   return [row.id,offerEntry(hash,result.state==='generated'?'available':result.state,
    summary.preview?summary:result.job??summary,result.job)];
  }));
  if(batch!==offerProgress)return;
  batch.entries=new Map(summaries.filter(Boolean));
  recordOfferProgress();
  showOfferProgress(batch);
  scheduleOfferProgress(batch);
 }
 function recordOfferProgress(){
  const batch=offerProgress,entry=batch?.entries.get(planId);
  if(!entry||batch.key!==offerKey)return;
  if(binding?.hash===entry.hash&&!referenceMode){
   const response=binding.response;
   const latest=response?.preview||(response?.assetVersion&&response.assetVersion!==entry.assetVersion)?response:entry;
   batch.entries.set(planId,offerEntry(entry.hash,'available',latest,entry.job));
  }
  else if(job?.geometryHash===entry.hash)batch.entries.set(planId,offerEntry(entry.hash,state,job,job));
  else return;
  showOfferProgress(batch);
  scheduleOfferProgress(batch);
 }
 function stopLookup(){
  clearTimeout(pollTimer);pollTimer=null;
  lookup?.abort();lookup=null;
 }
 function cancelPending(){
  if(state==='loading'){clearFrame();state='available';}
  else if(state==='checking'){++epoch;stopLookup();state='idle';}
  else if(lookup||pollTimer){++epoch;stopLookup();}
  progress={phase:'prepare'};
 }
 function enterExplorer(){
  if(modalExplorer())return;
  header.hidden=false;
  full.hidden=!document.fullscreenEnabled;
  if(exploring())return;
  previousFocus=document.activeElement;
  shell.removeAttribute('open');
  shell.showModal();
 }
 function exitExplorer(){
  if(!exploring())return;
  if(document.fullscreenElement===surface)document.exitFullscreen().catch(()=>{});
  if(!modalExplorer()){
   $('workspacePlan').click();
   $('workspacePlan').focus({preventScroll:true});
   return;
  }
  cancelPending();
  shell.close();
  shell.setAttribute('open','');
  header.hidden=true;
  zoomPlan(1);
  controls.plan.click();
  previousFocus?.focus({preventScroll:true});
 }
 close.onclick=exitExplorer;
 shell.addEventListener('cancel',event=>{event.preventDefault();exitExplorer();});
 full.onclick=()=>{
  if(document.fullscreenElement===surface)document.exitFullscreen().catch(()=>{});
  else surface.requestFullscreen().catch(()=>{});
 };
 document.addEventListener('fullscreenchange',()=>{
  const fullscreen=document.fullscreenElement===surface;
  full.setAttribute('aria-pressed',String(fullscreen));
  full.textContent=fullscreen?'Свернуть':'Полный экран';
 });
 function clearFrame(){
  clearTimeout(timeout);
  load?.abort();load=null;
  viewer?.destroy();viewer=null;frame=null;
  sentMode=null;
 }
 function technicalNavigation(){
  tour.dataset.technicalWalk=view==='fly'?'free':'walk';
  try{tour.click();}finally{delete tour.dataset.technicalWalk;}
 }
 function show(){
  const selectedView=mode==='2d'?'plan':view;
  for(const [name,button] of Object.entries(controls)){
   button.setAttribute('aria-pressed',String(name===selectedView));
  }
  const inExplorer=exploring();
  const live=state==='ready'&&selectedView!=='plan'&&$('viewReal').hidden;
  const verifiedOnly=Boolean(window.IRGEPremium);
  const canExplore=Boolean(offerKey)||['available','loading','ready'].includes(state);
  controls.exterior.textContent=inExplorer?'Снаружи':canExplore||verifiedOnly?'Открыть 3D':'Технический 3D';
  controls.exterior.classList.toggle('explore-primary',!inExplorer&&canExplore);
  entry.setAttribute('aria-label',canExplore?'Открыть интерактивную 3D-модель':verifiedOnly||state==='checking'?'Открыть 3D':'Открыть техническую 3D-модель');
  if(plan){
   const L=globalThis.IRGELocale,demo=matchRows[selected]?.source==='film';
   $('exploreTitle').textContent=(demo?(L?.t('Демо-дом','Demo home','Демо үй')??'Демо-дом'):(L?.t('Дом','Home','Үй')??'Дом'))+' · '+displayArea(plan.area);
  }
  planTools.hidden=selectedView!=='plan'||(!inExplorer&&!document.documentElement.dataset.workspaceTools);
  $('planZoomOut').disabled=planZoom<=1;
  const busy=inExplorer&&selectedView!=='plan'&&(['available','loading','checking','idle'].includes(state)||generationStates.has(state));
  const blocked=selectedView!=='plan'&&(verifiedOnly?!live:inExplorer&&technicalStates.has(state)&&
   (Boolean(offerKey)||state==='failed'&&assetVariants)&&!technicalAccepted);
  showLoading(busy);
  shell.dataset.assetState=state;
  shell.dataset.sceneLoading=String(busy);
  shell.dataset.sceneBlocked=String(blocked);
  $('exploreType').textContent=selectedView==='plan'?'Планировка':live?(referenceMode?'Базовая 3D-модель':'Интерактивная 3D-модель'):busy||blocked?'':'Техническая модель';
  const canChooseProfile=assetVariants&&(hasReference||referenceMode);
  quality.hidden=verifiedOnly||!canChooseProfile||!inExplorer||selectedView==='plan'||(!live&&state!=='loading'&&state!=='failed');
  quality.textContent=referenceMode?'Детальная 3D':'Базовая 3D';
  if(busy)quality.setAttribute('aria-label',referenceMode?'Переключиться на детальную 3D':'Переключиться на лёгкую базовую 3D');
  else quality.removeAttribute('aria-label');
  stage.dataset.liveVisible=String(live);
  if(frame)frame.dataset.visible=String(live);
  stage.setAttribute('aria-busy',String(busy&&selectedView!=='plan'));
  technicalView.hidden=verifiedOnly||!blocked||Boolean(offerKey);
  fallback.hidden=verifiedOnly||blocked||!['walk','fly'].includes(selectedView)||!technicalStates.has(state);
  fallback.textContent=selectedView==='fly'?'Технический полёт':'Техническая прогулка';
  const canRetry=offerKey||assetVariants&&matchRows[selected]?.source==='film';
  retry.hidden=inExplorer&&selectedView==='plan'||!canRetry||!['pending','unavailable','missing','error','failed','generation-failed','generation-error'].includes(state)||
   state==='generation-failed'&&job?.workerOnline&&!job.canRetry;
  retry.textContent=state==='generation-failed'&&job?.canRetry&&job.workerOnline?'Повторить генерацию':
   state==='failed'?'Повторить загрузку':state==='generation-error'||state==='generation-failed'?'Проверить состояние':'Проверить снова';
  const messages={
   checking:'Проверяем 3D-модель.',
   technical:verifiedOnly?'Детальная 3D-модель для этой планировки недоступна.':'Доступна техническая модель.',
   pending:'Подготовка 3D для этого варианта ещё не запущена.',
   unsupported:'Для этой планировки детальный 3D пока недоступен.',
   unavailable:'Генерация 3D временно недоступна. Попробуйте ещё раз позже.',
   missing:'Файлы детальной модели этого дома недоступны.',
   error:'Не удалось проверить наличие детальной модели.',
   available:'',
   loading:'Загружаем детальную 3D-модель.',
   ready:selectedView==='walk'?walkHelp:selectedView==='fly'?flyHelp:'',
   failed:'Не удалось открыть детальную 3D-модель.',
   'generation-failed':job?.workerOnline?'Не удалось создать детальную 3D-модель.':'Не удалось создать модель. Сервис генерации временно недоступен.',
   'generation-error':'Не удалось получить состояние генерации.'
  };
  const jobStatus=lookup||pollTimer?generationMessage()+'.':'Откройте 3D, чтобы проверить состояние модели.';
  const message=busy||inExplorer&&selectedView==='plan'?'':generationStates.has(state)?jobStatus:messages[state]??'';
  if(status.textContent!==message)status.textContent=message;
  $('sceneAvailability').hidden=!message&&fallback.hidden&&retry.hidden&&technicalView.hidden;
  if(matchRows[selected]?.source==='film'&&$('planOrigin').textContent!=='Эскиз демонстрационного дома.'){
   $('planOrigin').textContent='Эскиз демонстрационного дома.';
  }
  if(state==='ready'&&viewer&&sentMode!==selectedView){
   viewer.mode(selectedView);
   sentMode=selectedView;
  }
  if(verifiedOnly||selectedView!=='exterior')$('viewSwitch').hidden=true;
  $('reset').hidden=selectedView==='plan'||live||!$('viewReal').hidden;
 }
 function fail(){
  clearFrame();
  state='failed';
  show();
 }
 function getViewerHost(){
  if(!viewerHost){
   viewerHost=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='viewer/irge-host.js';
    script.onload=()=>window.IRGEViewerHost?resolve(window.IRGEViewerHost):reject(Error('3D viewer host unavailable'));
    script.onerror=()=>reject(Error('3D viewer host did not load'));
    document.head.append(script);
   }).catch(error=>{viewerHost=null;throw error;});
  }
  return viewerHost;
 }
 async function start(){
  if(state!=='available'||!binding)return;
  const request=new AbortController();
  load=request;
  progress={phase:'prepare'};
  state='loading';show();
  timeout=setTimeout(()=>{if(load===request)fail();},15000);
  const sceneUrl=new URL(binding.response?'viewer/irge.html':'viewer/irge-118.html',location.href);
  if(binding.response?.offerId){
   sceneUrl.searchParams.set('hash',binding.hash);
   sceneUrl.searchParams.set('assetVersion',binding.response.assetVersion);
  }
  if(referenceMode)sceneUrl.searchParams.set('assets','reference');
  try{
   const [response,host]=await Promise.all([fetch(sceneUrl,{method:'HEAD',signal:request.signal}),getViewerHost()]);
   if(load!==request)return;
   if(!response.ok){fail();return;}
   clearTimeout(timeout);
   const {hash,response:selection}=binding;
   viewer=host.mount(stage,selection??{status:'asset',geometryHash:hash},{
    viewerUrl:sceneUrl.href,expectedHash:hash,initialMode:mode==='2d'?'plan':view,
    onProgress(next){
     if(load!==request||state!=='loading'||!Object.hasOwn(loadingPhases,next?.phase))return;
     progress=next;
     showLoading(exploring()&&mode!=='2d');
    },
    onNavigation(next){
     if(load===request&&exploring()&&next==='walk'){view='walk';sentMode='walk';show();}
    },
    onExit(){if(load===request)exitExplorer();},
    onStatus(next,child){
     if(load!==request)return;
     if(next==='failed'){fail();return;}
     frame=child;frame.id='liveHouse';
     if(next==='loading')child.addEventListener('load',()=>globalThis.IRGELocale?.localize(child.contentDocument),{once:true});
     if(next==='ready'){clearTimeout(timeout);globalThis.IRGELocale?.localize(child.contentDocument);}
     state=next;show();
    }
   });
  }catch{
   if(load===request)fail();
  }
 }
 async function findAsset(current,key,id,signal,useReference){
  const hash=await IRGEPanoramaPlan.hash(current);
  if(!hash)return {state:'technical'};
  const pilot=window.IRGEHostedPilot;
  if(pilot){
   const response=key&&id&&!useReference?await pilot.resolve(key,id,hash,signal):null;
   return response?{state:'available',binding:{hash,response},hasReference:false}:{state:'failed'};
  }
  const preset=!key&&hash===IRGECinema.hash;
  const localDemo={state:'available',binding:{hash}};
  if(!key){
   if(!preset)return {state:'technical'};
   if(!assetVariants)return localDemo;
   try{
    const response=await fetch('/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},signal,
     body:JSON.stringify({brief:{area:118,bed:3,bath:2,utility:false},requestId:'irge-staging-demo-118'})});
    if(!response.ok)return useReference?localDemo:{state:'failed'};
    const offer=await response.json();
    const row=offer.rows?.find(row=>row.id==='house-'+hash);
    if(!row||await IRGEPanoramaPlan.hash(row.plan)!==hash)return useReference?localDemo:{state:'failed'};
    key=offer.key;id=row.id;
   }catch{return useReference?localDemo:{state:'failed'};}
  }
  if(typeof id!=='string'||!id)return {state:'error'};
  const headers={'content-type':'application/json'};
  if(useReference)headers['X-IRGE-Assets']='reference';
  const response=await fetch('/api/houses/resolve',{method:'POST',headers,body:JSON.stringify({offerKey:key,planId:id}),signal});
  if(response.status===404)return preset?(useReference?localDemo:{state:'failed'}):{state:'missing'};
  if(!response.ok)return preset?(useReference?localDemo:{state:'failed'}):{state:'error'};
  const result=await response.json();
  const spec=result.houseSpec;
  if(result.planId!==id||result.geometryVersion!==IRGEPanoramaPlan.version||
     result.geometryHash!==hash||spec?.schema!=='irge.house-spec/1'||spec.hash!==hash||
     await IRGEPanoramaPlan.hash(spec.p)!==hash)return {state:'failed'};
  if(['generation_queued','generation_running','generation_failed'].includes(result.status)){
   if(preset||useReference||result.status!=='generation_'+result.job?.status)return {state:'failed'};
   return jobResult(result.job,hash);
  }
  if(result.status==='generation_unavailable'){
   if(preset)return {state:'failed'};
   return result.job?jobResult(result.job,hash):{state:'unavailable'};
  }
  if(result.status==='generation_required')return preset?(useReference?localDemo:{state:'failed'}):{state:'pending'};
  if(result.status==='generation_unsupported')return preset?(useReference?localDemo:{state:'failed'}):{state:'unsupported'};
  if(result.status!=='asset'||result.asset?.schema!=='irge.house-assets/1'||
     (useReference?result.assetProfile==='pbr':result.assetProfile==='reference'))return {state:'failed'};
  if(!useReference){
   const expected=offerProgress?.key===key?offerProgress.entries.get(id)?.assetVersion:null;
   const known=expected||activePbrVersions.has(pbrVersionKey(key,id,hash));
   if((known||result.assetVersion!==undefined)&&!await confirmPbrVersion(key,id,hash,result,expected))return {state:'failed'};
  }
  return {state:'available',binding:{hash,response:result},hasReference:result.assetProfile!=='pbr'};
 }
 function jobResult(next,hash,id){
  if(!next||!(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/).test(next.id)||
     next.geometryHash!==hash||id&&next.id!==id||typeof next.workerOnline!=='boolean'||typeof next.canRetry!=='boolean'||
     !['queued','running','failed','ready'].includes(next.status))return {state:'generation-error'};
  const state=next.status==='ready'?'generated':next.status==='failed'?'generation-failed':next.status;
  return {state,job:next};
 }
 async function readJob(activeJob,retryJob,signal){
  const url='/api/house-jobs/'+activeJob.id+(retryJob?'/retry':'');
  const response=await fetch(url,{method:retryJob?'POST':'GET',cache:'no-store',signal});
  if(!response.ok&&!(retryJob&&response.status===409))return {state:'generation-error'};
  return jobResult((await response.json()).job,activeJob.geometryHash,activeJob.id);
 }
 async function check(useReference=false,action='resolve'){
  const activeJob=job,current=plan,key=offerKey,id=planId;
  if(action!=='resolve'&&!activeJob)return;
  const serial=++epoch;
  stopLookup();
  const request=new AbortController();
  lookup=request;
  if(action!=='poll'){
   clearFrame();
   referenceMode=useReference;technicalAccepted=false;
   binding=null;state='checking';progress={phase:'prepare'};
   if(action==='resolve')job=null;
   show();
  }
  const lookupTimer=setTimeout(()=>request.abort(),10000);
  let result;
  try{
   result=action==='resolve'?await findAsset(current,key,id,request.signal,useReference):
    await readJob(activeJob,action==='retry',request.signal);
   if(result.state==='generated'&&serial===epoch){
    result=await findAsset(current,key,id,request.signal,false);
    if(result.state!=='available'||result.binding.response?.assetProfile!=='pbr')result={state:'missing'};
   }
  }catch{
   result={state:action==='resolve'?'error':'generation-error'};
  }finally{
   clearTimeout(lookupTimer);
  }
  if(serial!==epoch)return;
  lookup=null;
  binding=result.binding;state=result.state;
  job=result.job??(state==='generation-error'?activeJob:null);
  if(result.hasReference!==undefined)hasReference=result.hasReference;
  if(generationStates.has(state)){
   const delay=Number.isSafeInteger(job.pollAfterMs)?Math.max(750,Math.min(job.pollAfterMs,30000)):2000;
   pollTimer=setTimeout(()=>{pollTimer=null;check(false,'poll');},delay);
  }
  recordOfferProgress();
  show();
  if(binding&&exploring()&&mode==='3d')start();
  else if(exploring()&&mode==='3d'&&['walk','fly'].includes(view)&&technicalStates.has(state)&&shell.dataset.sceneBlocked!=='true')technicalNavigation();
 }
 function update(){
  const next=options[selected];
  const key=document.documentElement.dataset.planServer==='enabled'?matchOfferKey:null;
  const id=key?matchRows[selected]?.id:null;
  trackOffer(key);
  if(next&&(next!==plan||key!==offerKey||id!==planId)){
   if(next!==plan)zoomPlan(1);
   plan=next;offerKey=key;planId=id;view='exterior';
   hasReference=matchRows[selected]?.source==='film';
   setRoof(true);elevation=.67;
   if(!canvas.hidden)draw(next);
   if(document.documentElement.dataset.offerPreview&&!exploring()){
    ++epoch;stopLookup();clearFrame();binding=null;job=null;state='idle';referenceMode=false;technicalAccepted=false;progress={phase:'prepare'};show();
   }else check();
  }else show();
 }
 function selectView(next){
  enterExplorer();
  view=next;
  setRoof(next==='exterior');
  elevation=next==='dollhouse'?.88:.67;
  selectMode('3d');
  if(['walk','fly'].includes(next)&&technicalStates.has(state)&&shell.dataset.sceneBlocked!=='true')technicalNavigation();
  else if(state==='idle')check(referenceMode);
  else if(generationStates.has(state)&&!pollTimer&&!lookup)check(false,'poll');
  else start();
 }
 document.documentElement.dataset.resultViews='true';
 controls.dollhouse.hidden=false;
 controls.walk.hidden=false;
 controls.fly.hidden=false;
 controls.plan.onclick=()=>{
  if(document.fullscreenElement===surface)document.exitFullscreen().catch(()=>{});
  cancelPending();
  if(!exploring()){
   if(state==='ready'){clearFrame();state='available';}
   header.hidden=true;
  }
  selectMode('2d');
 };
 document.addEventListener('irge:workspace-default-view',event=>{
  if(!offerKey||planId!==event.detail||document.documentElement.dataset.offerPreview)return;
  const tracked=offerProgress?.key===offerKey&&offerProgress.entries.get(planId)?.state==='available';
  const listed=matchHouseJobs.some(item=>item.planId===planId&&item.status==='asset');
  const privateReady=window.IRGEHostedPilot?.hasAsset(offerKey,planId);
  if(privateReady||tracked||listed||binding&&['available','ready'].includes(state))entry.click();
 });
 controls.exterior.onclick=()=>selectView('exterior');
 controls.dollhouse.onclick=()=>selectView('dollhouse');
 controls.walk.onclick=()=>selectView('walk');
 controls.fly.onclick=()=>selectView('fly');
 tour.textContent='Панорамы 360°';
 fallback.onclick=technicalNavigation;
 technicalView.onclick=()=>{
  technicalAccepted=true;show();
  if(['walk','fly'].includes(view))technicalNavigation();
  else canvas.focus({preventScroll:true});
 };
 retry.onclick=()=>{
  if(state==='generation-failed'&&job?.canRetry&&job.workerOnline)check(false,'retry');
  else if(job)check(false,'poll');
  else check();
 };
 quality.onclick=()=>check(!referenceMode);
 document.addEventListener('irge:plan-rendered',update);
 document.addEventListener('irge:project-context',event=>{
  if(!offerProgress?.requestId||offerProgress.requestId!==event.detail?.requestId)stopOfferProgress();
 });
 update();
}
document.addEventListener('DOMContentLoaded',setupResultViews,{once:true});
