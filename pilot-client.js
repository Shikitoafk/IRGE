'use strict';

(() => {
  if (document.documentElement.dataset.hostedPilot !== 'true') return;

  const id = name => document.getElementById(name);
  const L = window.IRGELocale;
  const t = (ru,en,kk) => L.t(ru,en,kk);
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const sha = /^[a-f0-9]{64}$/;
  const images = { exterior:'poster-exterior.webp', interior:'poster-interior.webp' };
  const scenes = { model:'baked.glb', roof:'roof.glb', illumination:'illumination.png' };
  const byOffer = new Map();
  const account = id('pilotAccess');
  const saved = id('pilotSaved');
  const invite = id('pilotInviteForm');
  const accessStatus = id('pilotAccessStatus');
  const codeErrors = {
    invalid_invite:['Код недействителен, истёк или уже использован.','This code is invalid, expired, or already used.'],
    generation_workers_unavailable:['Подготовка домов приостановлена. Повторите позже.','Home preparation is paused. Try again later.'],
    offer_quota_reached:['Лимит новых предложений исчерпан. Сохранённые проекты доступны.','You’ve reached your pilot limit. You can still open saved projects.'],
    offer_in_progress:['У вас уже готовится предложение. Откройте его в проектах.','You already have an offer in preparation. Open it from Saved projects.'],
    no_compatible_layout:['Подходящих домов нет. Уточните параметры участка или дома.','No compatible homes were found. Adjust your lot dimensions or brief.'],
    invalid_plan_request:['Проверьте площадь, комнаты и размеры участка.','Check the footprint, room counts, and lot dimensions.'],
    retry_limit:['Лимит повторов исчерпан.','This option has reached its retry limit.'],
    asset_unverified:['Версия модели пока недоступна.','This exact model version is currently unavailable.']
  };
  const stageText = {
    queued:['В очереди','Queued'], starting:['Подготовка','Getting started'], modeling:['Собираем дом','Building the model'],
    furnishing:['Мебель и материалы','Furnishing rooms and applying materials'], baking:['Настраиваем свет','Setting up lighting'],
    exporting:['Готовим прогулку','Preparing the walkthrough'], verifying:['Проверяем модель','Verifying the model'],
    capturing:['Готовим фасад и интерьер','Preparing exterior and interior previews'], uploading:['Сохраняем материалы','Saving the verified assets'],
    ready:['Готово','Ready'], failed:['Не удалось подготовить','Preparation failed']
  };
  let active, timer, revision, panel, started, inviteExpired = false;

  function make(tag,text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }

  function button(text, action) {
    const element = make('button',text);
    element.type = 'button';
    element.className = 'plain';
    element.onclick = action;
    return element;
  }

  function pathFor(offerId,jobId) {
    if (!uuid.test(offerId) || (jobId !== undefined && !uuid.test(jobId))) throw Error('Invalid project identifier');
    return `offers/${offerId}`+(jobId ? `/jobs/${jobId}` : '');
  }

  function address(offerId) {
    const url = new URL(location.href);
    if (offerId) url.searchParams.set('offer',offerId);
    else url.searchParams.delete('offer');
    history.replaceState(null,'',url);
  }

  function expired() {
    if (inviteExpired) return;
    inviteExpired = true;
    location.reload();
  }

  async function request(path, { body, signal, allowUnauthorized = false } = {}) {
    const timeout = AbortSignal.timeout(path==='offers' && body ? 60000 : 15000);
    const result = await fetch('/api/pilot/'+path,{method:body === undefined ? 'GET' : 'POST',
      headers:body === undefined ? undefined : {'Content-Type':'application/json'},
      body:body === undefined ? undefined : JSON.stringify(body),
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
      credentials:'same-origin',redirect:'error',cache:'no-store'});
    if (result.status === 401 && !allowUnauthorized) expired();
    return result;
  }

  function message(code,status) {
    if (Object.hasOwn(codeErrors,code)) return t(...codeErrors[code]);
    if (status === 404) return t('Проект недоступен в этой сессии.','This project is unavailable in your session.');
    if (status === 409) return t('Предложение изменилось. Откройте его заново.','This offer has changed. Reopen it and try again.');
    if (status === 422) return t(...codeErrors.invalid_plan_request);
    return t('Не удалось выполнить запрос. Попробуйте снова.','We couldn’t complete the request. Try again.');
  }

  function assetPath(offerId,row,file) {
    return '/api/pilot/'+pathFor(offerId,row.jobId)+'/assets/'+row.assetVersion+'/'+file;
  }

  function validAsset(offerId,row) {
    return row.status === 'asset' && row.asset?.schema === 'irge.house-assets/1' && sha.test(row.assetVersion) &&
      Object.entries(scenes).every(([role,file]) => row.asset[role]?.url === assetPath(offerId,row,file) && sha.test(row.asset[role].sha256));
  }

  function hasAsset(offerId,planId) {
    const row=byOffer.get(offerId)?.rows.find(row=>row.planId===planId);
    return Boolean(row && validAsset(offerId,row));
  }

  async function mapOffer(offer) {
    if (!uuid.test(offer?.offerId) || !Array.isArray(offer.rows) || offer.rows.length < 1 || offer.rows.length > 5 || offer.total !== offer.rows.length) throw Error('Invalid pilot offer');
    const seenPlans = new Set(), seenJobs = new Set(), seenHashes = new Set();
    const rows = await Promise.all(offer.rows.map(async row => {
      const spec = row.houseSpec;
      if (!row.planId || !uuid.test(row.jobId) || !sha.test(row.geometryHash) || row.geometryVersion !== IRGEPanoramaPlan.version ||
          spec?.schema !== 'irge.house-spec/1' || spec.hash !== row.geometryHash || seenPlans.has(row.planId) || seenJobs.has(row.jobId) || seenHashes.has(row.geometryHash)) throw Error('Invalid pilot house');
      seenPlans.add(row.planId);seenJobs.add(row.jobId);seenHashes.add(row.geometryHash);
      if (await IRGEPanoramaPlan.hash(spec.p) !== row.geometryHash) throw Error('Incorrect pilot geometry');
      return { id:row.planId, plan:spec.p, source:row.source, generation:row.generation };
    }));
    return { key:offer.offerId,requestId:offer.requestId,rows,plans:rows.map(row=>row.plan),pilotOffer:offer };
  }

  function projectFrom(offer, requestContext = {}) {
    const { area,bed,bath,utility } = offer.brief;
    const preferred = offer.selection;
    const row = preferred && offer.rows.find(row => row.jobId === preferred.jobId && row.assetVersion === preferred.assetVersion &&
      row.geometryHash === preferred.geometryHash && validAsset(offer.offerId,row));
    return {...requestContext,area,bed,bath,utility,...offer.options,family:requestContext.family ?? bed+1,
      workspaceId:offer.offerId,pilotOfferId:offer.offerId,requestId:offer.requestId,customerFlow:true,planId:row?.planId};
  }

  async function match(project, options) {
    const {area,bed,bath,utility,requestId,pilotOfferId} = project;
    const route = pilotOfferId ? pathFor(pilotOfferId) : 'offers';
    const response = await request(route,pilotOfferId ? {} : {body:{requestId,brief:{area,bed,bath,utility},options}});
    if (!response.ok) return response;
    const offer = await response.json();
    const mapped = await mapOffer(offer);
    byOffer.set(offer.offerId,offer);
    return new Response(JSON.stringify(mapped),{headers:{'Content-Type':'application/json'}});
  }

  function createProgress() {
    const wrapper=make('section');wrapper.id='pilotProgress';
    const status=make('p');status.setAttribute('role','status');
    const stages=make('ol');
    const refresh=button(t('Проверить состояние','Check status'),()=>void poll(active));
    const partial=button(t('Показать готовые варианты','Show ready options'),()=>openAvailable(byOffer.get(active)));
    partial.classList.add('pilot-open');
    wrapper.append(status,stages,refresh,partial);
    id('offerPreparation').append(wrapper);
    return { wrapper,status,stages,refresh,partial };
  }

  function openAvailable(offer) {
    const ready=offer.rows.filter(row=>validAsset(offer.offerId,row)).length;
    if (ready) window.IRGEOfferGallery.openReady({ready,total:offer.total});
  }

  function publish(offer) {
    const entries=new Map(offer.rows.map(row=>{
      const ready=validAsset(offer.offerId,row);
      const state=ready?'available':row.stage==='failed'?'generation-failed':row.stage==='queued'?'queued':'running';
      return [row.planId,{hash:row.geometryHash,state,assetVersion:ready?row.assetVersion:undefined,
        preview:ready?row.preview:undefined,pilot:{offerId:offer.offerId,jobId:row.jobId},job:{stage:row.stage}}];
    }));
    document.dispatchEvent(new CustomEvent('irge:offer-progress',{detail:{key:offer.offerId,entries}}));
  }

  function render(offer) {
    publish(offer);
    const ready=offer.rows.filter(row=>validAsset(offer.offerId,row)).length;
    const progress=id('offerProgressBar');
    progress.hidden=false;progress.max=offer.total;progress.value=ready;
    id('offerStages').hidden=true;
    const count=t(`${ready} из ${offer.total} домов готовы`,`${ready} of ${offer.total} homes ready`);
    if (id('offerMessage').textContent!==count) id('offerMessage').textContent=count;
    panel.status.textContent=offer.state==='paused' ? t('Подготовка приостановлена. Предложение сохранено.','Preparation is paused. Your offer is saved.') :
      offer.failed ? t('Некоторые варианты требуют внимания.','Some options need attention.') : '';
    panel.refresh.hidden=true;
    panel.partial.hidden=!ready || !['paused','needs_attention'].includes(offer.state);
    const next=JSON.stringify(offer.rows.map(row=>[row.jobId,row.stage,row.canRetry]));
    if (revision!==next) {
      revision=next;
      const focused=document.activeElement?.dataset.pilotJob;
      panel.stages.replaceChildren(...offer.rows.map((row,index)=>{
        const stage=stageText[row.stage] ?? stageText.queued;
        const li=make('li',t(`Вариант ${index+1}`,`Option ${index+1}`)+' · '+t(...stage));
        if (row.canRetry) {
          const retry=button(t('Повторить','Retry'),async()=>{
            retry.disabled=true;
            try {
              const response=await request(pathFor(offer.offerId,row.jobId)+'/retry',{body:{}});
              if (!response.ok) throw Error(message((await response.json()).error,response.status));
              await poll(offer.offerId);
            } catch(error) { panel.status.textContent=error.message; }
            finally { retry.disabled=false; }
          });
          retry.dataset.pilotJob=row.jobId;li.append(retry);
        }
        return li;
      }));
      if (focused) [...panel.stages.querySelectorAll('button')].find(node=>node.dataset.pilotJob===focused)?.focus();
    }
    if (ready===offer.total && offer.state==='ready') openAvailable(offer);
  }

  async function poll(offerId) {
    if (!offerId || active!==offerId || panel?.polling) return;
    clearTimeout(timer);
    const current=panel;
    current.polling=true;
    try {
      const response=await request(pathFor(offerId));
      if (!response.ok) throw Error('Status unavailable');
      const offer=await response.json();
      await mapOffer(offer);
      if (current!==panel || active!==offerId) return;
      byOffer.set(offerId,offer);
      render(offer);
      if (offer.state==='ready') return;
    } catch {
      if (current!==panel || active!==offerId) return;
      panel.status.textContent=t('Связь прервана. Предложение сохранено.','Connection interrupted. Your offer is saved.');
      panel.refresh.hidden=false;
    } finally {current.polling=false;}
    timer=setTimeout(()=>void poll(offerId),3500);
  }

  function stop() {
    clearTimeout(timer);active=null;revision=null;
    panel?.wrapper.remove();panel=null;
  }

  function track(matchResult) {
    const offer=matchResult.pilotOffer;
    if (!offer) return;
    stop();active=offer.offerId;
    const latest=byOffer.get(active)??offer;
    if (id('customerOffer').hidden) return;
    panel=createProgress();
    render(latest);
    if (latest.state!=='ready') timer=setTimeout(()=>void poll(active),3500);
  }

  async function resolve(offerId,planId,hash,signal) {
    const row=byOffer.get(offerId)?.rows.find(row=>row.planId===planId);
    if (!row || row.geometryHash!==hash || !validAsset(offerId,row)) return null;
    const response=await request(pathFor(offerId,row.jobId),{signal});
    if (!response.ok) return null;
    const exact=await response.json();
    if (exact.planId!==planId || exact.jobId!==row.jobId || exact.geometryHash!==hash || exact.houseSpec?.hash!==hash ||
        exact.geometryVersion!==IRGEPanoramaPlan.version || exact.houseSpec.schema!=='irge.house-spec/1' ||
        await IRGEPanoramaPlan.hash(exact.houseSpec.p)!==hash || exact.assetVersion!==row.assetVersion || !validAsset(offerId,exact) ||
        !await confirmPbrVersion(offerId,planId,hash,exact,row.assetVersion)) return null;
    return {...exact,offerId};
  }

  async function select(offerId,planId) {
    const offer=byOffer.get(offerId);
    const row=offer?.rows.find(row=>row.planId===planId);
    if (!row || !validAsset(offerId,row)) throw Error(message('asset_unverified'));
    const response=await request(pathFor(offerId)+'/selection',{body:{jobId:row.jobId,assetVersion:row.assetVersion}});
    const selected=await response.json();
    if (!response.ok) throw Error(message(selected.error,response.status));
    if (selected.jobId!==row.jobId || selected.geometryHash!==row.geometryHash || selected.assetVersion!==row.assetVersion) throw Error(message('asset_unverified'));
    byOffer.set(offerId,{...offer,selection:selected});
    return selected;
  }

  async function reopen(offerId) {
    const response=await request(pathFor(offerId));
    const offer=await response.json();
    if (!response.ok) throw Error(message(offer.error,response.status));
    await mapOffer(offer);
    byOffer.set(offerId,offer);
    return projectFrom(offer);
  }

  async function showSaved(openProject) {
    const list=id('pilotSavedList'),status=id('pilotSavedStatus');
    if (!saved.open) saved.showModal();
    list.replaceChildren();status.textContent=t('Загружаем проекты…','Loading saved projects…');
    try {
      const response=await request('offers');
      const offers=await response.json();
      if (!response.ok || !Array.isArray(offers)) throw Error(message(offers?.error,response.status));
      status.textContent=offers.length?'':t('У вас пока нет сохранённых предложений.','You don’t have any saved offers yet.');
      const date=new Intl.DateTimeFormat(L.tag,{month:'short',day:'numeric',year:'numeric'});
      list.replaceChildren(...offers.map(({id:offerId,brief,createdAt})=>{
        const li=make('li');
        const open=button(`${L.area(brief.area)} · ${date.format(createdAt)}`,async()=>{
          open.disabled=true;
          try {const project=await reopen(offerId);saved.close();openProject(project);}
          catch(error) {status.textContent=error.message;}
          finally {open.disabled=false;}
        });
        li.append(open);return li;
      }));
    } catch(error) {status.textContent=error.message;}
  }

  function boot({ openProject,start,showLanding }) {
    id('pilotAccessTitle').textContent=t('Доступ к пилоту IRGE','Access your IRGE pilot');
    id('pilotCodeLabel').textContent=t('Код приглашения','Invitation code');
    id('pilotInviteSubmit').textContent=t('Продолжить','Continue');
    id('pilotSavedTitle').textContent=t('Сохранённые проекты','Saved projects');
    id('pilotAccessRetry').textContent=t('Повторить проверку','Check again');
    account.addEventListener('cancel',event=>event.preventDefault());
    account.showModal();
    invite.hidden=true;
    const ready=async()=>{
      if(started)return;
      started=true;account.close();
      const savedButton=id('savedProjectsOpen');savedButton.hidden=false;
      savedButton.onclick=()=>void showSaved(openProject);
      const logout=button(t('Выйти','Sign out'),async()=>{
        logout.disabled=true;
        try {
          if (!(await request('logout',{body:{}})).ok) throw Error('Sign-out failed');
          address(null);location.reload();
        } catch {logout.disabled=false;logout.textContent=t('Повторить выход','Retry sign-out');}
      });
      logout.id='pilotLogout';savedButton.after(logout);
      const offerId=new URL(location.href).searchParams.get('offer');
      if (!uuid.test(offerId??'')) {start();return;}
      try {openProject(await reopen(offerId));}
      catch (error) {address(null);showLanding();void showSaved(openProject);id('pilotSavedStatus').textContent=error.message;}
    };
    const session=async()=>{
      accessStatus.textContent=t('Проверяем доступ…','Checking access…');
      id('pilotAccessRetry').hidden=true;
      try {
        const response=await request('status',{allowUnauthorized:true});
        if (response.ok) {await ready();return;}
        if(response.status!==401)throw Error('Session check failed');
        invite.hidden=false;accessStatus.textContent=t('Введите код, полученный от команды IRGE.','Enter the code from your IRGE pilot coordinator.');
        invite.elements.code.focus();
      } catch {accessStatus.textContent=message();id('pilotAccessRetry').hidden=false;}
    };
    id('pilotAccessRetry').onclick=session;
    invite.onsubmit=async event=>{
      event.preventDefault();
      const submit=id('pilotInviteSubmit');submit.disabled=true;
      try {
        const response=await request('invitation',{body:{code:invite.elements.code.value.trim()},allowUnauthorized:true});
        if (!response.ok) {accessStatus.textContent=message((await response.json()).error,response.status);return;}
        invite.reset();await ready();
      } catch {accessStatus.textContent=message();}
      finally {submit.disabled=false;}
    };
    void session();
  }

  function isPreview(entry,role,descriptor) {
    const binding=entry.pilot;
    return Boolean(binding && uuid.test(binding.offerId) && uuid.test(binding.jobId) &&
      descriptor.url===assetPath(binding.offerId,{jobId:binding.jobId,assetVersion:entry.assetVersion},images[role]));
  }

  window.IRGEHostedPilot = {boot,match,resolve,isPreview,hasAsset,select,track,stop,address,message,projectFrom,
    usesProgress:offer=>Boolean(offer?.pilotOffer)};
  window.IRGEPremium = window.IRGEHostedPilot;
})();
