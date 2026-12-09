'use strict';

window.IRGEPremium = (() => {
  const storageKey = 'irge-premium-offer-v1';
  const endpoint = '/api/premium-offer';
  const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
  let active, timer, panel, pending;
  const stages = { queued:'В очереди', starting:'Подготовка сцены', modeling:'Сборка дома', furnishing:'Мебель и материалы',
    baking:'Настройка освещения', exporting:'Подготовка прогулки', verifying:'Проверка модели', capturing:'Подготовка фасада и интерьера',
    ready:'Готово', failed:'Не удалось подготовить', worker_unavailable:'Подготовка приостановлена', preview_unavailable:'Кадры недоступны' };
  const node = (tag, text) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  };

  function stored() {
    try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; }
  }

  function save(token, requestId) {
    try { localStorage.setItem(storageKey,JSON.stringify({token,requestId})); } catch { /* A copied link also works. */ }
  }

  function request(token, route = endpoint, init = {}) {
    return fetch(route,{...init,headers:{...init.headers,authorization:'Bearer ' + token},signal:AbortSignal.timeout(12000)});
  }

  async function match(project, options) {
    const cached = stored();
    if (active && cached?.requestId !== project.requestId) {
      active = null;
      clearTimeout(timer);
      panel?.base.remove();
    }
    if (cached?.requestId === project.requestId && tokenPattern.test(cached.token)) {
      const response = await request(cached.token);
      if (response.ok) {
        const {offer} = await response.json();
        offer.premium.token = cached.token;
        return new Response(JSON.stringify(offer),{headers:{'content-type':'application/json'}});
      }
      if (response.status !== 404) return response;
    }
    const { area, bed, bath, utility, requestId } = project;
    return fetch('/api/plans/match',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({brief:{area,bed,bath,utility},options,requestId})});
  }

  async function reopen() {
    const hash = new URLSearchParams(location.hash.slice(1));
    const token = hash.get('resume');
    if (!token) return null;
    try {
      if (!tokenPattern.test(token)) throw Error('invalid token');
      const response = await request(token);
      if (!response.ok) throw Error('offer unavailable');
      const {request: brief} = await response.json();
      save(token,brief.requestId);
      history.replaceState(null,'',location.pathname + location.search);
      return {...brief.brief,...brief.options,requestId:brief.requestId,customerFlow:true,family:Math.max(1,brief.brief.bed + 1)};
    } catch {
      const message = node('p','Ссылка на сохранённое предложение недоступна. Проверьте, что запущен тот же локальный IRGE.');
      message.setAttribute('role','alert');
      document.body.prepend(message);
      return null;
    }
  }

  function render(status) {
    const { blender, capture } = status.health;
    const health = status.state === 'ready' ? 'Все модели и кадры проверены.' :
      !blender ? 'Подготовка домов приостановлена. Предложение и задания сохранены.' :
      !capture ? 'Подготовка кадров недоступна. Предложение сохранено.' : '';
    const shown = window.IRGELocale?.translate(health) ?? health;
    if (panel.health.textContent !== shown) panel.health.textContent = shown;
    panel.check.hidden = true;
    panel.time.textContent = status.eta ? `Примерно ${Math.ceil(status.eta.typicalSeconds / 60)}–${Math.ceil(status.eta.slowSeconds / 60)} мин по замерам очереди.` : '';
    const progress = document.getElementById('offerProgressBar');
    const counters = document.getElementById('offerMessage');
    progress.hidden = false;
    progress.max = Math.max(1,status.total);
    progress.value = status.ready;
    const count = `${status.ready} из ${status.total} домов готовы` +
      (status.blocked ? `. Требуют внимания: ${status.blocked}.` : ' с фасадом и интерьером.');
    const shownCount = window.IRGELocale?.translate(count) ?? count;
    if(counters.textContent!==shownCount)counters.textContent=shownCount;
    const browse = document.getElementById('offerBrowse');
    if (browse) browse.hidden = true;
    document.getElementById('offerStages').hidden = true;
    const focused = panel.jobs.contains(document.activeElement) ? document.activeElement.dataset.jobId : null;
    const jobSignature = JSON.stringify(status.jobs.map(({jobId,stage,canRetry})=>[jobId,stage,canRetry]));
    if (panel.jobs.dataset.signature !== jobSignature) {
      panel.jobs.dataset.signature = jobSignature;
      panel.jobs.replaceChildren(...status.jobs.map((job,index) => {
      const row = node('li',`Вариант ${index + 1} · ${stages[job.stage] ?? 'Проверка'}`);
      if (job.canRetry && job.jobId) {
        const retry = node('button','Повторить');
        retry.type = 'button';
        retry.dataset.jobId = job.jobId;
        retry.onclick = async () => {
          retry.disabled = true;
          try {
            const result = await fetch('/api/house-jobs/' + job.jobId + '/retry',{method:'POST'});
            if (!result.ok) panel.health.textContent = 'Повтор задания пока недоступен.';
            else void poll(active);
          } catch { panel.health.textContent = 'Связь потеряна. Задание сохранено.'; }
          finally { retry.disabled = false; }
        };
        row.append(' ',retry);
      }
      return row;
      }));
      if (focused) Array.from(panel.jobs.querySelectorAll('button')).find(button=>button.dataset.jobId===focused)?.focus();
    }
    status.jobs.forEach((job,index)=>{
      const card = document.querySelector(`[data-offer-index="${index}"]`);
      card?.querySelectorAll('.offer-explore,.offer-approve').forEach(button => { button.disabled = job.stage !== 'ready'; });
    });
    panel.open.hidden = !(status.ready && (status.state === 'ready' || status.blocked));
    panel.open.onclick = () => IRGEOfferGallery.openReady(status);
    if (status.state === 'ready') IRGEOfferGallery.openReady(status);
    panel.form.hidden = !status.outbox || status.notification !== 'none';
    if (status.notification !== 'none') panel.note.textContent = status.notification === 'subscribed'
      ? 'Согласие сохранено. После завершения запись появится в локальном outbox.'
      : 'Уведомление записано в локальный outbox. Email ещё не доставлялся.';
  }

  function makePanel(token) {
    const base = node('section');
    base.id = 'premiumGeneration';
    const health = node('p'), time = node('p'), jobs = node('ol');
    health.setAttribute('role','status');
    const check = node('button','Проверить состояние');
    check.type = 'button';
    check.hidden = true;
    check.onclick = () => { void poll(token); };
    const open = node('button','Показать готовые варианты');
    open.type = 'button';
    const link = node('a','Ссылка для повторного открытия');
    link.href = location.pathname + location.search + '#resume=' + token;
    const form = node('form'), label = node('label','Email для уведомления '), input = node('input');
    input.type = 'email'; input.required = true; input.autocomplete = 'email'; input.maxLength = 254;
    label.append(input);
    const consentLabel = node('label'), consent = node('input');
    consent.type = 'checkbox'; consent.required = true;
    consentLabel.append(consent,' Согласен сохранить email для одного уведомления о готовности.');
    const submit = node('button','Сохранить согласие');
    const note = node('p'); note.setAttribute('role','status');
    form.append(label,consentLabel,submit);
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        const result = await request(token,endpoint + '/notification',{method:'POST',
          headers:{'content-type':'application/json'},body:JSON.stringify({email:input.value,consent:consent.checked})});
        if (!result.ok) throw Error('subscription failed');
        form.reset(); form.hidden = true;
        note.textContent = 'Согласие сохранено для локального outbox. Email не отправлялся.';
      } catch { note.textContent = 'Не удалось сохранить согласие. Повторите попытку.'; }
      finally { submit.disabled = false; }
    };
    base.append(health,check,time,jobs,open,link,form,note);
    document.getElementById('offerPreparation').append(base);
    return {base,health,check,time,jobs,open,form,note};
  }

  async function poll(token) {
    if (active !== token || pending === token) return;
    clearTimeout(timer);
    pending = token;
    try {
      const response = await request(token);
      if (!response.ok) throw Error('progress unavailable');
      const {offer} = await response.json();
      if (active !== token) return;
      render(offer.premium);
      if (offer.premium.state === 'ready' && offer.premium.notification !== 'subscribed') return;
    } catch {
      if (active === token) {
        panel.health.textContent = 'Связь восстановится автоматически. Предложение сохранено.';
        panel.check.hidden = false;
      }
    } finally { if (pending === token) pending = null; }
    if (active === token) timer = setTimeout(() => poll(token),3500);
  }

  function track(offer) {
    if (!tokenPattern.test(offer.premium?.token)) return;
    clearTimeout(timer);
    panel?.base.remove();
    active = offer.premium.token;
    save(active,offer.requestId);
    panel = makePanel(active);
    render(offer.premium);
    timer = setTimeout(() => poll(active),3500);
  }

  return { match, reopen, track, usesProgress: offer => Boolean(offer?.premium) };
})();
