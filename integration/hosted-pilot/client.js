'use strict';

const get = id => document.getElementById(id);
const stages = {queued:'В очереди',starting:'Запуск рендера',modeling:'Геометрия',furnishing:'Мебель и материалы',
  baking:'Запекание света',exporting:'Экспорт модели',verifying:'Проверка сцены',capturing:'Фасад и интерьер',
  uploading:'Проверка и сохранение файлов',ready:'Готово',failed:'Ошибка подготовки'};
const errors = {invalid_invite:'Код недействителен или уже использован.',generation_workers_unavailable:'Генерация временно недоступна.',
  offer_quota_reached:'Лимит анкет исчерпан.',offer_in_progress:'У вас уже готовится предложение.',
  no_compatible_layout:'Подходящих планировок пока нет. Уточните параметры.',retry_limit:'Лимит повторов исчерпан.',
  invalid_plan_request:'Проверьте площадь, комнаты и размеры участка.'};
let selected, timer, revision, draftId, draftBody;
let viewer, viewerScript;

function element(tag,text) {
  const node = document.createElement(tag);
  if (text) node.textContent=text;
  return node;
}
const button=(text,action)=>{ const node=element('button',text);node.type='button';node.onclick=action;return node; };
const notify=message=>{ get('status').textContent=message; };
function unauthenticated() {
  clearTimeout(timer);selected=null;
  if (get('scene').open) get('scene').close();
  get('workspace').hidden=true;get('logout').hidden=true;get('invite').hidden=false;
  get('offers').replaceChildren();get('variants').replaceChildren();get('current').hidden=true;
}
async function openScene(offerId,row) {
  const dialog=get('scene'), status=get('view-status');
  dialog.showModal();
  status.textContent='Загружаем детальную модель.';
  try {
    const exact=await api(`offers/${offerId}/jobs/${row.jobId}`);
    if (exact.geometryHash!==row.geometryHash || exact.assetVersion!==row.assetVersion) throw Error('Model changed');
    viewerScript ??= new Promise((resolve,reject)=>{
      const script=element('script');script.src='/viewer/irge-host.js';script.onload=resolve;script.onerror=reject;
      document.head.append(script);
    }).catch(error=>{viewerScript=null;throw error;});
    await viewerScript;
    if (!dialog.open) return;
    const asset={schema:exact.asset.schema};
    for (const [role,name] of Object.entries({model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'})) {
      asset[role]={...exact.asset[role],url:`/api/house-assets/${row.geometryHash}/${name}`};
    }
    viewer=window.IRGEViewerHost.mount(get('viewer'),{...exact,asset},{expectedHash:row.geometryHash,
      onStatus:value=>{status.textContent=value==='ready'?'Детальная модель готова.':
        value==='failed'?'Модель пока не открылась. Повторите попытку.':'Загружаем детальную модель.';},
      onExit:()=>dialog.close()});
  } catch {status.textContent='Модель недоступна. Повторите попытку.';}
}
get('scene').addEventListener('close',()=>{viewer?.destroy();viewer=null;});
get('scene').querySelectorAll('[data-mode]').forEach(control=>control.onclick=()=>viewer?.mode(control.dataset.mode));
async function api(route,body) {
  const response=await fetch('/api/pilot/'+route,body===undefined ? {} :
    {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const json=await response.json();
  if (!response.ok) {
    if (response.status===401) unauthenticated();
    throw Error(errors[json.error] ?? 'Запрос пока недоступен. Попробуйте ещё раз.');
  }
  return json;
}
function show(offer) {
  const key=JSON.stringify([offer.ready,offer.failed,offer.workerAvailable,offer.rows.map(row=>[row.jobId,row.stage,row.assetVersion,row.canRetry])]);
  if (key===revision) return;
  revision=key;
  get('current').hidden=false;
  get('progress').textContent=`${offer.ready} из ${offer.total} готовы.` +
    (offer.state==='paused' ? ' Воркер недоступен. Предложение сохранено.' : '');
  get('variants').replaceChildren(...offer.rows.map((row,index)=>{
    const card=element('article');
    card.append(element('h3',`Вариант ${index+1} · ${row.houseSpec.brief.area} м²`),
      element('p',row.source==='initial'?'Каталожная планировка':row.generation?.kind==='learned'?'Спланировано Pilot 6':'Спланировано по правилам'),
      element('p',stages[row.stage] ?? 'Ожидание подтверждения'));
    if (row.preview) for (const [role,image] of Object.entries(row.preview.images)) {
      const img=element('img');img.src=image.url;img.alt=role==='exterior'?'Фасад':'Интерьер';
      img.width=image.width;img.height=image.height;img.loading='lazy';card.append(img);
    }
    if (row.asset) {
      card.append(button('Открыть 3D',()=>openScene(offer.offerId,row)));
      for (const [role,f] of Object.entries({model:row.asset.model,roof:row.asset.roof,illumination:row.asset.illumination})) {
        const link=element('a',{model:'Скачать модель',roof:'Скачать кровлю',illumination:'Скачать карту света'}[role]);
        link.href=f.url;link.download='';card.append(element('p'));card.lastChild.append(link);
      }
    }
    if (row.canRetry) card.append(button('Повторить',async()=>{
      try { show(await api(`offers/${offer.offerId}/jobs/${row.jobId}/retry`,{})); }
      catch (error) { notify(error.message); }
    }));
    return card;
  }));
}
async function poll() {
  clearTimeout(timer);
  const id=selected;
  try {
    const status=await api(id?'offers/'+id:'status');
    if (id!==selected) return;
    get('submit').disabled=!status.workerAvailable;
    if (id) show(status);
    if (!id) notify(status.workerAvailable?'Генерация доступна.':'Воркер недоступен. Сохранённые предложения доступны.');
  } catch (error) { if (!get('workspace').hidden) notify(error.message); }
  if (!get('workspace').hidden && id===selected) timer=setTimeout(poll,3500);
}
function open(id) { selected=id;revision=null;void poll(); }
async function signedIn() {
  const rows=await api('offers');
  get('invite').hidden=true;get('workspace').hidden=false;get('logout').hidden=false;
  get('offers').replaceChildren(...rows.map(({id,brief})=>{
    const li=element('li');li.append(button(`${brief.area} м²`,()=>open(id)));return li;
  }));
  open(selected ?? rows[0]?.id);
}
get('invite').onsubmit=async event=>{
  event.preventDefault();
  try {
    await api('invitation',{code:new FormData(event.target).get('code').trim()});event.target.reset();await signedIn();
  } catch (error) { notify(error.message); }
};
get('logout').onclick=async()=>{ try { await api('logout',{});unauthenticated();notify(''); } catch(error) { notify(error.message); } };
get('brief').onsubmit=async event=>{
  event.preventDefault();const form=new FormData(event.target);
  const body={brief:{area:Number(form.get('area')),bed:Number(form.get('bed')),bath:Number(form.get('bath')),utility:form.has('utility')},
    options:{width:form.get('width')?Number(form.get('width')):undefined,depth:form.get('depth')?Number(form.get('depth')):undefined,
      allowRotation:form.has('allowRotation')}};
  const fingerprint=JSON.stringify(body);
  if (draftBody!==fingerprint) {draftBody=fingerprint;draftId=crypto.randomUUID();}
  get('submit').disabled=true;
  try {const offer=await api('offers',{...body,requestId:draftId});selected=offer.offerId;notify('Анкета сохранена.');await signedIn();}
  catch (error) {notify(error.message);get('submit').disabled=false;}
};
signedIn().catch(()=>unauthenticated());
