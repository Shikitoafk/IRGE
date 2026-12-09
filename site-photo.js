'use strict';
(()=>{
 const dlg=$('siteDialog'), photo=$('sitePhoto'), overlay=$('siteHouse'), input=$('siteFile'), result=$('siteResult');
 const status=$('siteStatus'), save=$('siteSave'), retry=$('siteRetry'), original=$('siteOriginal'), mask=$('siteMaskMode');
 const name=$('siteVariantInfo'), ctx=overlay.getContext('2d');
 const example=window.IRGECompetitionMontage;
 const exampleLink=example&&Object.assign(document.createElement('a'),{
  href:example.illustration,target:'_blank',rel:'noopener',
  textContent:'Готовый пример фотомонтажа',hidden:true
 });
 if(exampleLink)save.parentElement.after(exampleLink);
 const controls=Object.fromEntries(['X','Y','Scale','Angle','Horizon','Lens','Roll','Sun','Elevation','Softness','Exposure','Warmth','Shadow','Brush'].map(key=>
  [key.toLowerCase(),$('site'+key)]));
 const layer=document.createElement('canvas'), layerCtx=layer.getContext('2d');
 let url='',loading='',workspaceId=null,active=null,request=null,montage=null,sequence=0,raf=0,pointer=null,engineLoad;
 let strokes=[],maskDirty=true,horizonPoint=null,rendered=null;
 const embedded=()=>dlg.parentElement.id==='workspaceLandPanel';
 const values=()=>Object.fromEntries(Object.entries(controls).map(([key,value])=>[key,Number(value.value)]));

 function current(){
  const plan=options[selected],row=matchRows[selected];
  if(!plan)return null;
  return {plan,planId:row?.id,key:matchOfferKey};
 }
 function state(next,message,canRetry=false){
  dlg.dataset.montageState=next;
  status.textContent=message;
  save.disabled=next!=='ready';
  retry.hidden=!canRetry;
  $('siteHorizonPick').disabled=next!=='ready';
  overlay.hidden=next!=='ready'||original.checked;
  if(exampleLink)exampleLink.hidden=next!=='ready'||dlg.dataset.geometryHash!==example.geometryHash||
   dlg.dataset.assetVersion!==example.assetVersion;
 }
 function clearModel(){
  sequence++;
  request?.abort();request=null;
  montage?.dispose();montage=null;
  rendered=null;
  active=null;
  delete dlg.dataset.geometryHash;
  delete dlg.dataset.assetVersion;
  state('idle','');
 }
 function resetMask(){
  strokes=[];
  pointer=null;
  maskDirty=true;
  $('siteMaskUndo').disabled=true;
  $('siteMaskClear').disabled=true;
 }
 function resetAdjustments(){
  for(const input of Object.values(controls))input.value=input.defaultValue;
  original.checked=false;
  mask.checked=false;
  overlay.dataset.tool='move';
  horizonPoint=null;
  $('siteHorizonPick').setAttribute('aria-pressed','false');
  resetMask();
 }
 function remove(){
  if(url)URL.revokeObjectURL(url);
  if(loading)URL.revokeObjectURL(loading);
  url=loading='';
  photo.removeAttribute('src');input.value='';result.hidden=true;
  $('siteUploadLabel').textContent='Добавить фото';
  resetAdjustments();
  clearModel();
 }
 function getEngine(){
  if(!engineLoad)engineLoad=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='viewer/site-montage.js';
   script.onload=()=>window.IRGESiteMontage?resolve(window.IRGESiteMontage):reject(Error('Missing montage engine'));
   script.onerror=()=>reject(Error('Missing montage engine'));
   document.head.append(script);
  }).catch(error=>{engineLoad=null;throw error;});
  return engineLoad;
 }
 async function sync(){
  if(!dlg.open||result.hidden||!photo.complete||!photo.naturalWidth)return;
  const next=current();
  if(!next){clearModel();return;}
  const {plan,planId,key}=next;
  name.textContent=displayArea(plan.area)+' · '+displayDimensions(plan.width,plan.depth);
  if(active?.plan===plan&&active.key===key&&active.planId===planId){drawSoon();return;}
  clearModel();
  active=next;
  if(!key||!planId||document.documentElement.dataset.planServer!=='enabled'){
   state('unavailable','Фотомонтаж доступен для выбранного проекта с готовой детальной 3D-сценой.');
   return;
  }
  const serial=sequence;
  const controller=new AbortController();
  request=controller;
  const {signal}=controller;
  state('loading','Проверяем детальную модель выбранного дома…');
  try{
   const hash=await IRGEPanoramaPlan.hash(plan);
   signal.throwIfAborted();
   const resolve = async()=>{
    const response=await fetch('/api/houses/resolve',{method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({offerKey:key,planId}),signal,cache:'no-store'});
    if(!response.ok)throw Error('Could not resolve the exact house');
    return response.json();
   };
   const selection=window.IRGEHostedPilot?await IRGEHostedPilot.resolve(key,planId,hash,signal):await resolve();
   if(!selection)throw Error('Could not resolve the exact house');
   if(selection.planId!==planId||selection.geometryHash!==hash||selection.houseSpec?.hash!==hash)throw Error('Wrong house selection');
   if(selection.status!=='asset'){
    if(serial===sequence)state('unavailable','Детальная 3D-сцена ещё не готова. Проверьте её после завершения генерации.',true);
    return;
   }
   if(selection.assetProfile==='reference')throw Error('Detailed PBR scene required');
   const knownVersion=activePbrVersions.has(pbrVersionKey(key,planId,hash));
   if((knownVersion||selection.assetVersion!==undefined)&&!await confirmPbrVersion(key,planId,hash,selection))throw Error('Wrong verified asset version');
   const engine=await getEngine();
   signal.throwIfAborted();
   const instance=await engine.mountMontage({selection,hash,signal,onTransfer:(loaded,total)=>{
    if(serial!==sequence)return;
    if(loaded===total)status.textContent='Подготавливаем материалы и свет…';
    else status.textContent='Загружаем проверенную модель · '+fmt(loaded/1048576)+' из '+fmt(total/1048576)+' МБ';
   },onLost:()=>{
    if(serial!==sequence)return;
    clearModel();
    state('error','Графический контекст потерян. Можно повторить без удаления фотографии.',true);
   }});
   if(serial!==sequence){instance.dispose();return;}
   if(instance.hash!==hash){instance.dispose();throw Error('Wrong verified model');}
   montage=instance;
   dlg.dataset.geometryHash=hash;
   if(selection.assetVersion)dlg.dataset.assetVersion=selection.assetVersion;
   state('ready','');
   drawSoon();
  }catch(error){
   if(signal.aborted||serial!==sequence)return;
   controller.abort();
   state('error','Не удалось открыть детальную модель этого дома. Фото сохранено в этой вкладке.',true);
   console.warn('IRGE montage:',error.message);
  }finally{if(serial===sequence)request=null;}
 }
 function paintMask(width,height){
  if(layer.width!==width||layer.height!==height){
   layer.width=width;layer.height=height;maskDirty=true;
  }
  if(!maskDirty)return;
  maskDirty=false;
  drawMask(layerCtx,width,height,strokes);
 }
 function drawMask(target,width,height,strokes){
  target.clearRect(0,0,width,height);
  target.fillStyle='black';
  for(const stroke of strokes){
   const radius=stroke.radius*width;
   const points=stroke.points;
   target.lineCap='round';target.lineJoin='round';
   target.strokeStyle='black';target.lineWidth=radius*2;
   target.filter='blur('+Math.max(.7,radius*.16)+'px)';
   target.beginPath();
   target.arc(points[0][0]*width,points[0][1]*height,radius,0,Math.PI*2);
   target.fill();
   target.beginPath();
   target.moveTo(points[0][0]*width,points[0][1]*height);
   for(const [x,y] of points.slice(1))target.lineTo(x*width,y*height);
   target.stroke();
  }
  target.filter='none';
 }
 function paint(width,height,guide=false){
  if(overlay.width!==width||overlay.height!==height){overlay.width=width;overlay.height=height;}
  ctx.clearRect(0,0,width,height);
  if(!montage)return false;
  const {brush,...placement}=values();
  const pose=JSON.stringify([width,height,placement]);
  if(pose!==rendered){
   if(!montage.draw(width,height,placement)){rendered=null;return false;}
   rendered=pose;
  }
  ctx.drawImage(montage.canvas,0,0,width,height);
  if(strokes.length){
   paintMask(width,height);
   ctx.globalCompositeOperation='destination-out';
   ctx.drawImage(layer,0,0);
   ctx.globalCompositeOperation='source-over';
  }
  if(guide&&horizonPoint){
   ctx.beginPath();
   ctx.arc(horizonPoint[0]*width,horizonPoint[1]*height,5,0,Math.PI*2);
   ctx.fillStyle='#f2d18d';ctx.strokeStyle='#262821';ctx.lineWidth=2;
   ctx.fill();ctx.stroke();
  }
  return true;
 }
 function drawSoon(){
  if(raf||!dlg.open||!montage||original.checked)return;
  raf=requestAnimationFrame(()=>{
   raf=0;
   const rect=photo.getBoundingClientRect();
   if(!rect.width||!rect.height)return;
   const ratio=Math.min(window.devicePixelRatio||1,1.5,1536/Math.max(rect.width,rect.height));
   paint(Math.max(1,Math.round(rect.width*ratio)),Math.max(1,Math.round(rect.height*ratio)),true);
  });
 }
 function autoLight(){
  if(!photo.naturalWidth)return;
  const canvas=Object.assign(document.createElement('canvas'),{width:64,height:40});
  const sample=canvas.getContext('2d',{willReadFrequently:true});
  sample.drawImage(photo,0,0,64,40);
  const d=sample.getImageData(0,0,64,40).data;
  let left=0,right=0,air=0,land=0,neutral=0,temp=0;
  for(let y=1;y<39;y++)for(let x=0;x<64;x++){
   const idx=(y*64+x)*4,[r,g,b]=[d[idx],d[idx+1],d[idx+2]];
   const light=(.2126*r+.7152*g+.0722*b)/255;
   if(y<14){
    air+=light;
    if(x<32)left+=light;else right+=light;
    if(Math.max(r,g,b)-Math.min(r,g,b)<58&&light>.33){temp+=(r-b)/255;neutral++;}
   }
   if(y>22)land+=light;
  }
  air/=13*64;land/=16*64;
  controls.exposure.value=String(lim((land-.45)*1.5,-.55,.4).toFixed(2));
  controls.warmth.value=String(Math.round(lim(neutral?temp/neutral*155:0,-26,26)));
  controls.softness.value=String(Math.round(lim(55-50*(air-land),26,68)));
  controls.shadow.value=String(Math.round(lim(58+45*(air-land),48,76)));
  if(Math.abs(left-right)>26)controls.sun.value=left>right?'145':'38';
  drawSoon();
 }
 async function loadPhoto(file){
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){
   status.textContent='Выберите JPG, PNG или WebP не больше 15 МБ.';input.value='';return;
  }
  if(loading)URL.revokeObjectURL(loading);
  const next=loading=URL.createObjectURL(file),probe=new Image();
  probe.src=next;
  try{await probe.decode();}
  catch{
   if(loading===next){loading='';URL.revokeObjectURL(next);input.value='';status.textContent='Не удалось открыть это фото.';}
   return;
  }
  if(loading!==next)return;
  if(url)URL.revokeObjectURL(url);
  url=next;loading='';
  resetAdjustments();
  photo.src=url;result.hidden=false;
  $('siteUploadLabel').textContent='Заменить фото';
 }
 function openPlot(){
  if(!options[selected]||dlg.open)return;
  if(embedded()){document.dispatchEvent(new Event('irge:workspace-land'));dlg.show();}
  else dlg.showModal();
  void sync();
 }
 function closePlot(){
  if(embedded()){$('workspacePlan').click();$('workspacePlan').focus({preventScroll:true});}
  else{dlg.close();$('legacySiteOpen').focus({preventScroll:true});}
 }
 dlg.addEventListener('close',clearModel);
 $('siteOpen').onclick=$('legacySiteOpen').onclick=openPlot;
 $('siteUse').onclick=$('siteClose').onclick=closePlot;
 $('siteRemove').onclick=()=>{remove();input.focus();};
 $('siteReset').onclick=()=>{resetAdjustments();autoLight();drawSoon();};
 $('siteAutoLight').onclick=autoLight;
 retry.onclick=()=>{active=null;void sync();};

 save.onclick=()=>{
  if(!montage||!photo.naturalWidth||dlg.dataset.montageState!=='ready')return;
  const montageHash=montage.hash.slice(0,12);
  const ratio=Math.min(1,2400/Math.max(photo.naturalWidth,photo.naturalHeight));
  const width=Math.round(photo.naturalWidth*ratio),height=Math.round(photo.naturalHeight*ratio);
  if(!paint(width,height)){status.textContent='Переместите основание дома ниже линии горизонта.';return;}
  const output=Object.assign(document.createElement('canvas'),{width,height}),g=output.getContext('2d');
  g.drawImage(photo,0,0,width,height);g.drawImage(overlay,0,0);
  drawSoon();
  output.toBlob(blob=>{
   if(!blob){status.textContent='Не удалось сохранить PNG.';return;}
   const link=document.createElement('a'),uri=URL.createObjectURL(blob);
   link.href=uri;link.download='IRGE-site-'+montageHash+'.png';
   link.click();
   setTimeout(()=>URL.revokeObjectURL(uri),3000);
  },'image/png');
 };
 for(const input of Object.values(controls))input.addEventListener('input',()=>{
  controls.y.value=String(Math.max(+controls.y.value,+controls.horizon.value+7));
  drawSoon();
 });
 original.onchange=()=>{overlay.hidden=original.checked||dlg.dataset.montageState!=='ready';drawSoon();};
 function stopHorizon(){
  $('siteHorizonPick').setAttribute('aria-pressed','false');
  horizonPoint=null;
  overlay.dataset.tool=mask.checked?'mask':'move';
 }
 $('siteHorizonPick').onclick=()=>{
  if(overlay.dataset.tool==='horizon'){stopHorizon();status.textContent='';drawSoon();return;}
  original.checked=false;overlay.hidden=false;mask.checked=false;
  overlay.dataset.tool='horizon';
  $('siteHorizonPick').setAttribute('aria-pressed','true');
  status.textContent='Укажите две точки на видимом горизонте.';
  drawSoon();
 };
 mask.onchange=()=>{stopHorizon();status.textContent='';drawSoon();};
 $('siteMaskUndo').onclick=()=>{
  strokes.pop();maskDirty=true;
  $('siteMaskUndo').disabled=$('siteMaskClear').disabled=!strokes.length;
  drawSoon();
 };
 $('siteMaskClear').onclick=()=>{resetMask();drawSoon();};
 function point(event,rect){
  return [lim((event.clientX-rect.left)/rect.width,0,1),lim((event.clientY-rect.top)/rect.height,0,1)];
 }
 overlay.onpointerdown=event=>{
  if(!montage||!event.isPrimary||event.button!==0)return;
  const rect=overlay.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  if(overlay.dataset.tool==='horizon'){
   const next=point(event,rect);
   if(horizonPoint){
    const dx=next[0]-horizonPoint[0],dy=next[1]-horizonPoint[1];
    if(Math.abs(dx)<.12){status.textContent='Выберите вторую точку дальше по горизонтали.';return;}
    const center=horizonPoint[1]+dy*(.5-horizonPoint[0])/dx;
    controls.horizon.value=String(lim(Math.round(center*100),10,85));
    controls.roll.value=String(lim(Math.atan(dy*rect.height/(dx*rect.width))*180/Math.PI,-18,18));
    controls.y.value=String(Math.max(+controls.y.value,+controls.horizon.value+7));
    stopHorizon();
    status.textContent='';
   }else{
    horizonPoint=next;
    status.textContent='Укажите вторую точку горизонта.';
   }
   drawSoon();return;
  }
  overlay.setPointerCapture(event.pointerId);
  pointer={id:event.pointerId,rect,start:point(event,rect),x:+controls.x.value,y:+controls.y.value};
  if(mask.checked){
   pointer.stroke={radius:+controls.brush.value/1000,points:[pointer.start]};
   strokes.push(pointer.stroke);maskDirty=true;
   $('siteMaskUndo').disabled=$('siteMaskClear').disabled=false;
   drawSoon();
  }
 };
 overlay.onpointermove=event=>{
  if(!pointer||pointer.id!==event.pointerId)return;
  const next=point(event,pointer.rect);
  if(pointer.stroke){
   pointer.stroke.points.push(next);maskDirty=true;
  }else{
   controls.x.value=String(lim(pointer.x+100*(next[0]-pointer.start[0]),5,95));
   controls.y.value=String(lim(pointer.y+100*(next[1]-pointer.start[1]),+controls.horizon.value+7,97));
  }
  drawSoon();
 };
 overlay.onpointerup=overlay.onpointercancel=overlay.onlostpointercapture=event=>{
  if(pointer?.id===event.pointerId)pointer=null;
 };
 input.addEventListener('change',()=>loadPhoto(input.files[0]));
 photo.addEventListener('load',()=>{autoLight();void sync();});
 document.addEventListener('irge:plan-rendered',()=>void sync());
 document.addEventListener('irge:site-photo',event=>loadPhoto(event.detail));
 document.addEventListener('irge:project-created',remove);
 document.addEventListener('irge:project-context',event=>{
  const {orientation,width,depth,workspaceId:next}=event.detail;
  if(workspaceId&&workspaceId!==next)remove();
  workspaceId=next;
  const info=$('siteContext');
  const L=globalThis.IRGELocale,t=(ru,en,kk)=>L?.t(ru,en,kk)??ru;
  info.textContent=[orientation&&t('Въезд · ','Driveway access · ','Кіру · ')+(L?.translate(orientation)??orientation),
   (width||depth)&&t('Предел дома · ','Building limits · ','Үйдің шектері · ')+
   [width&&displayLength(width)+t(' шириной',' wide',' ені'),depth&&displayLength(depth)+t(' глубиной',' deep',' тереңдігі')].filter(Boolean).join(', ')].filter(Boolean).join(' / ');
  info.hidden=!info.textContent;
 });
 new ResizeObserver(drawSoon).observe(photo);
 window.IRGESitePhotoHQ?.install({dialog:dlg,save,status,snapshot:()=>{
  if(!dlg.open||dlg.dataset.montageState!=='ready'||!active||!montage||!dlg.dataset.assetVersion)return null;
  const foreground=strokes.map(stroke=>({radius:stroke.radius,points:stroke.points.slice()}));
  return {
   image:photo,photoSrc:photo.src,plan:active.plan,placement:values(),
   geometryHash:montage.hash,assetVersion:dlg.dataset.assetVersion,
   mask:(width,height)=>{
    if(!foreground.length)return null;
    const copy=document.createElement('canvas');copy.width=width;copy.height=height;
    const context=copy.getContext('2d');
    drawMask(context,width,height,foreground);
    return context.getImageData(0,0,width,height);
   }
  };
 }});
})();
