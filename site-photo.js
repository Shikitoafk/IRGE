'use strict';
(()=>{
 const dlg=$('siteDialog'), photo=$('sitePhoto'), house=$('siteHouse'), input=$('siteFile'), result=$('siteResult');
 const picker=$('siteVariant'), variantInfo=$('siteVariantInfo');
 const status=$('siteStatus'), controls=['siteX','siteY','siteScale','siteAngle','siteTilt'].map($);
 let url='',loading='',pointer=null;
 let variant=0,referenceDiagonal=0,referenceHeight=0,workspaceId=null;
 function setVariant(index){
  variant=index;const plan=options[variant];if(!plan)return;
  variantInfo.textContent=fmt(plan.area)+' м² по контуру · '+fmt(plan.width)+' × '+fmt(plan.depth)+' м';
  redraw();
 }
 function preparePicker(){
  picker.replaceChildren(...options.map((p,i)=>{
   const detail=document.querySelector('[data-v="'+i+'"] .variant-benefit')?.textContent;
   return new Option(variantName(i)+(detail?' · '+detail:''),i);
  }));
  referenceDiagonal=Math.max(...options.map(p=>Math.hypot(p.width,p.depth)));
  referenceHeight=Math.max(...options.map(p=>p.height));
  picker.value=String(selected);setVariant(selected);
 }
 picker.onchange=()=>setVariant(Number(picker.value));
 function redraw(){
  if(!dlg.open||result.hidden||!options[variant])return;
  const [x,y,scale,angle,tilt]=controls.map(e=>Number(e.value));
  draw(options[variant],house,{referenceDiagonal,referenceHeight,x:x/100,y:y/100,scale:scale/100,angle:angle*Math.PI/180,tilt:tilt*Math.PI/180});
 }
 function remove(){
  if(url)URL.revokeObjectURL(url);if(loading)URL.revokeObjectURL(loading);
  url=loading='';photo.removeAttribute('src');input.value='';result.hidden=true;status.textContent='';
  $('siteUploadLabel').textContent='Добавить фото';
  controls.forEach(x=>x.value=x.defaultValue);
 }
 const embedded=()=>dlg.parentElement.id==='workspaceLandPanel';
 function openPlot(){
  if(!options[selected]||dlg.open)return;
  if(embedded()){
   document.dispatchEvent(new Event('irge:workspace-land'));
   dlg.show();
  }else dlg.showModal();
  preparePicker();redraw();
 }
 function closePlot(){
  if(embedded()){$('workspacePlan').click();$('workspacePlan').focus({preventScroll:true});}
  else{dlg.close();$('legacySiteOpen').focus({preventScroll:true});}
 }
 $('siteOpen').onclick=$('legacySiteOpen').onclick=openPlot;
 document.addEventListener('irge:plan-rendered',()=>{if(embedded()&&dlg.open)preparePicker();});
 $('siteUse').onclick=()=>{
  if(!dlg.open||!options[variant])return;
  stopReveal();choose(variant);document.dispatchEvent(new Event('irge:variant-selected'));
  closePlot();
 };
 $('siteClose').onclick=closePlot;
 $('siteSave').onclick=()=>{
  if(!url||result.hidden||!photo.naturalWidth||!house.width)return;
  redraw();
  const filename='IRGE-uchastok-'+(variant+1)+'.png';
  const limit=2048,ratio=Math.min(1,limit/Math.max(photo.naturalWidth,photo.naturalHeight));
  const output=document.createElement('canvas');
  output.width=Math.max(1,Math.round(photo.naturalWidth*ratio));output.height=Math.max(1,Math.round(photo.naturalHeight*ratio));
  const g=output.getContext('2d');
  if(!g){status.textContent='Этот браузер не смог сохранить примерку.';return;}
  try{
   g.drawImage(photo,0,0,output.width,output.height);
   g.drawImage(house,0,0,output.width,output.height);
   output.toBlob(blob=>{
    if(!blob){status.textContent='Не удалось создать PNG. Попробуйте другое фото.';return;}
    const link=document.createElement('a'),uri=URL.createObjectURL(blob);link.href=uri;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(uri),3000);
    if(!result.hidden)status.textContent='PNG подготовлен. Проверьте загрузки браузера.';
   },'image/png');
  }catch{status.textContent='Не удалось сохранить примерку. Попробуйте другое фото.';}
 };
 $('siteRemove').onclick=()=>{remove();input.focus();};
 document.addEventListener('irge:project-created',remove);
 controls.forEach(e=>e.addEventListener('input',redraw));
 async function loadPhoto(file){
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){status.textContent='Выберите JPG, PNG или WebP не больше 15 МБ.';input.value='';return;}
  if(loading)URL.revokeObjectURL(loading);
  const next=loading=URL.createObjectURL(file),probe=new Image();probe.src=next;
  try{await probe.decode();}catch{if(loading===next){URL.revokeObjectURL(next);loading='';input.value='';status.textContent='Не удалось открыть это фото.';}return;}
  if(loading!==next)return;
  if(url)URL.revokeObjectURL(url);
  url=next;loading='';photo.src=url;result.hidden=false;
  $('siteUploadLabel').textContent='Заменить фото';
  status.textContent='Фото участка добавлено.';
  redraw();
 }
 input.addEventListener('change',()=>loadPhoto(input.files[0]));
 document.addEventListener('irge:site-photo',event=>loadPhoto(event.detail));
 document.addEventListener('irge:project-context',event=>{
  const {orientation,width,depth,workspaceId:nextId}=event.detail;
  if(workspaceId&&workspaceId!==nextId)remove();
  workspaceId=nextId;
  const info=$('siteContext');
  info.textContent=[orientation&&'Въезд · '+orientation,(width||depth)&&'Предел дома · '+[width&&width+' м шириной',depth&&depth+' м глубиной'].filter(Boolean).join(', ')].filter(Boolean).join('   /   ');
  info.hidden=!info.textContent;
 });
 photo.addEventListener('load',redraw);
 house.onpointerdown=e=>{
  house.setPointerCapture(e.pointerId);
  const rect=house.getBoundingClientRect();
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY,px:+controls[0].value,py:+controls[1].value,w:rect.width,h:rect.height};
 };
 house.onpointermove=e=>{
  if(!pointer||pointer.id!==e.pointerId||!pointer.w||!pointer.h)return;
  controls[0].value=String(lim(pointer.px+100*(e.clientX-pointer.x)/pointer.w,0,100));
  controls[1].value=String(lim(pointer.py+100*(e.clientY-pointer.y)/pointer.h,0,100));redraw();
 };
 house.onpointerup=house.onpointercancel=house.onlostpointercapture=()=>pointer=null;
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(redraw).observe(house);
})();
