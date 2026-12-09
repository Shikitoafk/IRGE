'use strict';

(function(local){
  const M_PER_FOOT = .3048;
  const M2_PER_SQFT = M_PER_FOOT ** 2;
  const number = (value, lang, places = 1) => new Intl.NumberFormat(lang, {maximumFractionDigits: places}).format(value);
  const areaInput = (meters, imperial) => imperial ? Math.round(meters / M2_PER_SQFT) : meters;
  const areaMeters = (value, imperial) => imperial ? Math.round(value * M2_PER_SQFT) : Number(value);
  const lengthInput = (meters, imperial) => imperial ? Number((meters / M_PER_FOOT).toFixed(3)) : meters;
  function lengthMeters(value, imperial) {
    if (value === '') return NaN;
    if (!imperial) return Number(value);
    const raw = String(value).trim();
    const parts = raw.match(/^(\d+)\s*(?:['′]|ft)\s*(?:(\d+(?:\.\d+)?)\s*(?:["″]|in)?)?$/i);
    if (parts && Number(parts[2]) >= 12) return NaN;
    const feet = parts ? Number(parts[1]) + Number(parts[2] ?? 0) / 12 :
      /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    return Math.round(feet * M_PER_FOOT * 100) / 100;
  }
  function feetAndInches(meters) {
    const inches = Math.round(meters / (M_PER_FOOT / 12));
    return `${Math.floor(inches / 12)}′ ${inches % 12}″`;
  }
  const units = {M_PER_FOOT, M2_PER_SQFT, areaInput, areaMeters, lengthInput, lengthMeters, feetAndInches};
  if (typeof module !== 'undefined' && module.exports) { module.exports = units; return; }

  const prefsKey = 'irge-customer-display-v1', draftKey = 'irge-intake-display-reload-v1';
  const langTags = {ru:'ru-KZ',en:'en-US',kk:'kk-KZ'};
  const query = new URLSearchParams(location.search);
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(prefsKey)) || {}; } catch {}
  const valid = (value, choices) => choices.includes(value) ? value : undefined;
  const hosted = document.documentElement.dataset.hostedPilot === 'true';
  const lang = valid(query.get('lang'), Object.keys(langTags)) ?? valid(stored.lang, Object.keys(langTags)) ?? (hosted ? 'en' : 'ru');
  const system = valid(query.get('units'), ['metric','imperial']) ?? valid(stored.system, ['metric','imperial']) ?? (lang === 'en' ? 'imperial' : 'metric');
  const currency = valid(query.get('currency'), ['USD','KZT']) ?? valid(stored.currency, ['USD','KZT']) ?? (lang === 'en' ? 'USD' : 'KZT');
  const tag = langTags[lang], imperial = system === 'imperial';
  const saved = {lang,system,currency};
  if (query.has('lang') || query.has('units') || query.has('currency')) {
    try { localStorage.setItem(prefsKey, JSON.stringify(saved)); } catch {}
  }
  const dictionary = local.IRGECopy || {};
  const normalize = text => text.replace(/\s+/g, ' ').trim();
  const t = (ru,en,kk) => (lang === 'en' ? en : lang === 'kk' ? kk : null) || ru;
  const areaLabel = imperial ? t('кв. фут','sq ft','шаршы фут') : t('м²','m²','м²');
  const lengthLabel = imperial ? t('фут','ft','фут') : t('м','m','м');
  const area = meters => number(areaInput(meters, imperial), tag) + ' ' + areaLabel;
  const length = meters => imperial ? feetAndInches(meters) : number(meters, tag, 2) + ' ' + lengthLabel;
  const dimensions = (width,depth) => imperial ? length(width)+' × '+length(depth) : number(width,tag,2)+' × '+length(depth);
  function money(value, code = currency) {
    return new Intl.NumberFormat(tag,{style:'currency',currency:code,maximumFractionDigits:0}).format(value);
  }
  const cyrillic = /[А-Яа-яЁё]/;
  const skipped = 'script,style,code,.bubble.user,[data-user-copy],[contenteditable]';
  function translate(text) {
    if (lang === 'ru'&&!imperial) return text;
    if (!text || !cyrillic.test(text)) return text;
    const key = normalize(text), entry = dictionary[key];
    let result = t(key,entry?.[0],entry?.[1]);
    if (result === key && lang !== 'ru') {
      for (const [pattern,render] of local.IRGEPatterns || []) {
        const parts = key.match(pattern);
        if (parts) { result = render(parts,lang); break; }
      }
    }
    if (result === key && !(entry&&lang!=='ru')) {
      const n = '([0-9]+(?:[.,][0-9]+)?)';
      result = result.replace(new RegExp(n+'\\s*×\\s*'+n+'\\s*м(?![²а-я])','gu'),
        (_,w,d)=>dimensions(Number(w.replace(',','.')),Number(d.replace(',','.'))));
      result = result.replace(new RegExp(n+'\\s*м²','gu'),(_,a)=>area(Number(a.replace(',','.'))));
      result = result.replace(new RegExp(n+'\\s*м(?![²а-я])','gu'),(_,m)=>length(Number(m.replace(',','.'))));
    }
    if (result === key) return text;
    return (text.match(/^\s*/)?.[0] ?? '') + result + (text.match(/\s*$/)?.[0] ?? '');
  }
  const documents = new WeakSet();
  const attributes = ['aria-label','aria-description','title','placeholder','alt','content'];
  function localize(doc) {
    if (!doc?.documentElement || documents.has(doc)) return;
    documents.add(doc);
    doc.documentElement.lang = lang;
    doc.documentElement.dataset.locale = lang;
    doc.documentElement.dataset.units = system;
    if (lang === 'ru'&&!imperial) return;
    const copy = node => {
      if (node.nodeType === 3) {
        const el=node.parentElement;
        if (!el || el.closest(skipped)||el.tagName==='TEXTAREA') return;
        const translated=translate(node.data);
        if (translated!==node.data) node.data=translated;
        return;
      }
      if (node.nodeType !== 1 || node.closest(skipped)) return;
      if(node.tagName==='OPTION'&&!node.hasAttribute('value'))node.value=node.textContent;
      for(const key of attributes) {
        if(key==='content'&&!node.matches('meta[name=description]'))continue;
        const value=node.getAttribute(key), localized=translate(value);
        if(value!==localized)node.setAttribute(key,localized);
      }
      for(const child of node.childNodes)copy(child);
    };
    copy(doc.documentElement);
    new MutationObserver(changes=>{
      for (const change of changes) {
        if (change.type==='childList') for (const node of change.addedNodes) copy(node);
        else copy(change.target);
      }
    }).observe(doc.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attributes});
  }
  function rememberIntake(payload) { try { sessionStorage.setItem(draftKey,JSON.stringify(payload)); } catch {} }
  function takeIntake() {
    try {
      const value=sessionStorage.getItem(draftKey);
      if(value)sessionStorage.removeItem(draftKey);
      return value ? JSON.parse(value) : null;
    }catch{return null;}
  }
  function takeReload() {
    try {
      const value=sessionStorage.getItem(prefsKey);
      sessionStorage.removeItem(prefsKey);
      return value;
    }catch{return null;}
  }
  function settings() {
    const dialog=document.getElementById('localeDialog'), form=document.getElementById('localeForm');
    if (!form || !dialog) return;
    form.elements.language.value=lang;
    form.elements.units.value=system;
    form.elements.currency.value=currency;
    for(const button of document.querySelectorAll('[data-open-locale]')) {
      button.onclick=()=>dialog.showModal();
    }
    form.onsubmit=event=>{
      event.preventDefault();
      const next={lang:form.elements.language.value,system:form.elements.units.value,currency:form.elements.currency.value};
      if(next.lang===lang&&next.system===system&&next.currency===currency){dialog.close();return;}
      document.dispatchEvent(new Event('irge:display-changing'));
      try { localStorage.setItem(prefsKey,JSON.stringify(next)); } catch {}
      try {
        const screen=document.getElementById('customerOffer').hidden ?
          document.getElementById('workspace').hidden ? 'landing' : 'workspace' : 'offer';
        sessionStorage.setItem(prefsKey,screen);
      } catch {}
      const destination=new URL(location.href);
      destination.searchParams.set('lang',next.lang);
      destination.searchParams.set('units',next.system);
      destination.searchParams.set('currency',next.currency);
      location.assign(destination);
    };
  }
  local.IRGELocale = Object.freeze({...units,lang,tag,system,imperial,currency,t,translate,localize,area,areaLabel,length,lengthLabel,dimensions,money,
    number:(value,places=1)=>number(value,tag,places),rememberIntake,takeIntake,takeReload});
  document.addEventListener('DOMContentLoaded',()=>{settings();localize(document);},{once:true});
})(typeof window === 'undefined' ? globalThis : window);
