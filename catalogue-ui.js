'use strict';
(()=>{
 const dlg=$('catalogueDialog'),rDlg=$('renderBriefDialog'),list=$('catalogueList'),status=$('catalogueStatus'),form=$('catalogueSearch'),intro=$('welcome');
 const field={area:'searchArea',bed:'searchBeds',bath:'searchBaths',utility:'searchUtility',width:'searchWidth',depth:'searchDepth'};
 const photoModal=$('realExampleDialog');$('realExampleClose').onclick=()=>photoModal.close();
 let cameFromIntro=false,returnIntro=true,displayedPlan=null;
 const query=()=>{const v=Object.fromEntries(Object.entries(field).map(([k,id])=>[k,$(id).value]));if(v.utility)v.utility=v.utility==='yes';return {...v,limit:6};};
 function thumb(p){const S=75/Math.max(p.width,p.depth),X=60-p.width*S/2,Y=45-p.depth*S/2;
 return '<svg viewBox="0 0 120 90" aria-hidden="true" focusable="false">'+p.rooms.map(r=>'<rect x="'+(X+r.x*S)+'" y="'+(Y+r.y*S)+'" width="'+r.w*S+'" height="'+r.d*S+'" fill="'+r.color+'" stroke="#695f54" stroke-width=".9"/>').join('')+'</svg>';}
 const sign=n=>(n>0?'+':'−')+fmt(Math.abs(n));
 function hybridSearch(q){
  const both=IRGEHybrid.filter(p=>(!q.width||p.width<=+q.width)&&(!q.depth||p.depth<=+q.depth));
  const searched=both.map(p=>({id:p.catalogueId,plan:p,variant:0,source:'hybrid',brief:{area:120,bed:3,bath:2,utility:false},delta:{area:q.area?120-Number(q.area):0,bed:q.bed?3-Number(q.bed):0,bath:q.bath?2-Number(q.bath):0,utility:q.utility===true}}));
  const exact=searched.filter(x=>!x.delta.bed&&!x.delta.bath&&!x.delta.utility);
  return {matches:exact.slice(0,q.limit),nearby:exact.length?[]:searched.slice(0,q.limit),total:exact.length,catalogueSize:IRGEHybrid.length};
 }
 function drawCatalogue(){
  let found;try{found=$('searchOrigin').value==='hybrid'?hybridSearch(query()):IRGECatalogue.search(query());}catch{status.textContent='Проверьте значения фильтров.';return;}
  const rows=found.matches.length?found.matches:found.nearby;
  const hybrid=$('searchOrigin').value==='hybrid';
  status.textContent=found.total?'Подходят по комнатам: '+found.total+' из '+found.catalogueSize+'. Площадь отсортирована по близости.':rows.length?'Точного совпадения по комнатам нет. Показаны ближайшие варианты с отличиями.':'Эскизов с такими габаритами нет. Увеличьте пределы или соберите свой план.';
  if(hybrid)status.textContent+=' Эксперимент: предложения модели перестроены для связности и проходов.';
  list.replaceChildren(...rows.map(row=>{
   const {plan:p,brief:b,delta:d}=row,card=document.createElement('article');card.className='catalogue-card';
   const differences=[d.area?sign(d.area)+' м²':null,d.bed?sign(d.bed)+' сп.':null,d.bath?sign(d.bath)+' сануз.':null,d.utility?'другая котельная':null].filter(Boolean);
   card.innerHTML='<div class="catalogue-thumb">'+thumb(p)+'</div><div><h3>'+fmt(b.area)+' м² <small>· '+fmt(p.width)+' × '+fmt(p.depth)+' м</small></h3><p>Спальни: '+b.bed+' · Санузлы: '+b.bath+'<br>'+ (b.utility?'С котельной':'Без котельной')+'</p><p class="cat-delta">'+(differences.length?'От запроса: '+differences.join(' · '):'По заданным фильтрам')+'</p></div>';
   if(row.source==='hybrid'){const label=document.createElement('small');label.textContent=row.id+' · модель + коррекция';card.children[1].append(label);}
   const btn=document.createElement('button');btn.type='button';btn.textContent='Открыть план';btn.setAttribute('aria-label','Открыть план '+b.area+' м², вариант '+(row.variant+1));btn.dataset.catalogueId=row.id;
   btn.onclick=()=>{returnIntro=false;dlg.close();document.dispatchEvent(new CustomEvent('irge:catalogue-choice',{detail:{...b,variant:row.variant,source:'catalogue',hybridPlan:row.source==='hybrid'?p:null}}));};card.append(btn);
   if(row.id==='irge-p1-120-3-2-n-1'){const img=$('realExampleImg').cloneNode();img.removeAttribute('id');img.alt='';card.querySelector('.catalogue-thumb').replaceChildren(img);card.querySelector('.catalogue-thumb').classList.add('has-facade');const v=document.createElement('button');v.type='button';v.textContent='Посмотреть фасад';v.className='catalogue-look';v.onclick=()=>photoModal.showModal();card.append(v);}
   return card;
  }));
 }
 function open(){
  cameFromIntro=intro.open;returnIntro=true;
  if(cameFromIntro)intro.close();
  if($('workspace').dataset.sample==='false'&&!$('drawing').hidden){$('searchArea').value=$('area').value;$('searchBeds').value=$('bed').value;$('searchBaths').value=$('bath').value;$('searchUtility').value=$('utility').checked?'yes':'no';}
  dlg.showModal();drawCatalogue();
 }
 $('catalogueOpen').onclick=$('catalogueFromIntro').onclick=open;
 $('catalogueClose').onclick=()=>dlg.close();
 dlg.addEventListener('close',()=>{if(cameFromIntro&&returnIntro&&!intro.open){intro.showModal();$('catalogueFromIntro').focus();}});
 form.onsubmit=e=>{e.preventDefault();drawCatalogue();};
 $('catalogueCustom').onclick=()=>{const q=query(),seed=[q.area&&q.area+' м²',q.bed&&q.bed+' спальни',q.bath&&q.bath+' санузла',q.utility===''?'':q.utility?'с котельной':'без котельной'].filter(Boolean).join(', ');returnIntro=false;dlg.close();document.dispatchEvent(new CustomEvent('irge:catalogue-custom',{detail:seed}));};
 $('renderBriefOpen').onclick=()=>{
  const p=displayedPlan=options[selected];if(!p)return;
  const side=o=>p.rooms.filter(r=>(r.x===0)===o&&['living','kitchen','bed'].includes(r.t)).length;
  $('renderText').value='Use the attached floor plan as the geometry reference. Render this single-storey family home at a front-right three-quarter angle with real daylight. Footprint '+p.width.toFixed(2)+' m wide × '+p.depth.toFixed(2)+' m deep. Keep one front entry and no front or rear windows. The right wall has '+side(false)+' window openings, the left wall has '+side(true)+'. Preserve footprint, room locations, wall openings and window positions. Low charcoal flat roof; warm mineral plaster, matte timber door, realistic shadows. No extra floors, rooms, doors, or cars. Output a realistic exterior illustration, not a new floor plan.';
  if(p.layout==='cross-hall')$('renderText').value='Use the attached floor plan as the exact geometry reference. Illustrate this single-storey family house, '+p.width.toFixed(2)+' m wide by '+p.depth.toFixed(2)+' m deep. Preserve the front door and the two front windows drawn in blue, the rear bedroom windows and no windows along either side. Keep all floor-plan openings, scale and proportions. Use real daylight, muted warm plaster, low charcoal flat roof and natural materials. Output an exterior illustration, not a replacement plan.';
  $('renderMessage').textContent='';rDlg.showModal();
 };
 $('renderBriefClose').onclick=()=>rDlg.close();
 $('renderCopy').onclick=async()=>{const t=$('renderText');try{await navigator.clipboard.writeText(t.value);$('renderMessage').textContent='Промпт скопирован.';}catch{t.focus();t.select();$('renderMessage').textContent='Текст выделен. Нажмите Ctrl+C или выберите «Копировать».';}};
 $('renderPng').onclick=()=>{
  if(!displayedPlan)return;
  const uri=URL.createObjectURL(new Blob([svg(displayedPlan)],{type:'image/svg+xml'})),im=new Image();
  im.onload=()=>{const c=document.createElement('canvas');c.width=1400;c.height=1400;const g=c.getContext('2d');g.fillStyle='#f7f8f4';g.fillRect(0,0,c.width,c.height);const ratio=1280/Math.max(im.width,im.height);g.drawImage(im,(1400-im.width*ratio)/2,(1400-im.height*ratio)/2,im.width*ratio,im.height*ratio);URL.revokeObjectURL(uri);
   c.toBlob(b=>{if(b)download(b,'IRGE-plan.png','image/png');else $('renderMessage').textContent='Не удалось сохранить PNG.';},'image/png');};
  im.onerror=()=>{URL.revokeObjectURL(uri);$('renderMessage').textContent='Не удалось подготовить PNG. В студии доступен экспорт SVG.';};im.src=uri;
 };
})();
