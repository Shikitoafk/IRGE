'use strict';
(()=>{
 const dlg=$('siteDialog'), photo=$('sitePhoto'), house=$('siteHouse'), input=$('siteFile'), result=$('siteResult');
 const status=$('siteStatus'), controls=['siteX','siteY','siteScale','siteAngle','siteTilt'].map($);
 let url='',loading='',pointer=null;
 function redraw(){
  if(!dlg.open||result.hidden||!options[selected])return;
  const [x,y,scale,angle,tilt]=controls.map(e=>Number(e.value));
  draw(options[selected],house,{x:x/100,y:y/100,scale:scale/100,angle:angle*Math.PI/180,tilt:tilt*Math.PI/180});
 }
 function remove(){
  if(url)URL.revokeObjectURL(url);if(loading)URL.revokeObjectURL(loading);
  url=loading='';photo.removeAttribute('src');input.value='';result.hidden=true;status.textContent='';
  controls.forEach(x=>x.value=x.defaultValue);
 }
 $('siteOpen').onclick=()=>{if(!options[selected])return;dlg.showModal();redraw();};
 $('siteClose').onclick=()=>dlg.close();
 $('siteSave').onclick=()=>{
  if(!url||result.hidden||!photo.naturalWidth||!house.width)return;
  redraw();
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
    const link=document.createElement('a'),uri=URL.createObjectURL(blob);link.href=uri;link.download='IRGE-uchastok-'+(selected+1)+'.png';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(uri),3000);
    if(!result.hidden)status.textContent='PNG подготовлен. Проверьте загрузки браузера.';
   },'image/png');
  }catch{status.textContent='Не удалось сохранить примерку. Попробуйте другое фото.';}
 };
 $('siteRemove').onclick=()=>{remove();input.focus();};
 document.addEventListener('shanyraq:ready',remove);
 controls.forEach(e=>e.addEventListener('input',redraw));
 input.addEventListener('change',async()=>{
  const file=input.files[0];
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){status.textContent='Выберите JPG, PNG или WebP не больше 15 МБ.';input.value='';return;}
  if(loading)URL.revokeObjectURL(loading);
  const next=loading=URL.createObjectURL(file),probe=new Image();probe.src=next;
  try{await probe.decode();}catch{if(loading===next){URL.revokeObjectURL(next);loading='';input.value='';status.textContent='Не удалось открыть это фото.';}return;}
  if(loading!==next)return;
  if(url)URL.revokeObjectURL(url);
  url=next;loading='';photo.src=url;result.hidden=false;
  status.textContent='Фото готово. Дом поставлен на снимок.';
  redraw();
 });
 photo.addEventListener('load',redraw);
 house.onpointerdown=e=>{
  house.setPointerCapture(e.pointerId);
  const rect=house.getBoundingClientRect();
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY,px:+controls[0].value,py:+controls[1].value,w:rect.width,h:rect.height};
 };
 house.onpointermove=e=>{
  if(!pointer||pointer.id!==e.pointerId)return;
  controls[0].value=String(lim(pointer.px+100*(e.clientX-pointer.x)/pointer.w,0,100));
  controls[1].value=String(lim(pointer.py+100*(e.clientY-pointer.y)/pointer.h,0,100));redraw();
 };
 house.onpointerup=house.onpointercancel=house.onlostpointercapture=()=>pointer=null;
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(redraw).observe(house);
})();
