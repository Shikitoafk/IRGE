'use strict';

// Browser-local search and plan reuse. This store never holds photos, prompts,
// identity data, or media. Bump PLAN_VERSION when generator geometry changes.
const IRGEMatch = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const engine = node ? require('./engine.js') : { generate, audit, bathZoning, labelBathZones, isCross, crossBorder };
  const catalogue = node ? require('./catalogue-engine.js') : IRGECatalogue;
  const loadHybrid = () => {
    if (!node) return typeof IRGEHybrid === 'undefined' ? [] : IRGEHybrid;
    try { return require('./hybrid-catalogue.js'); }
    catch (e) { if (e.code === 'MODULE_NOT_FOUND') return []; throw e; }
  };
  const PLAN_VERSION = 2, storageKey = `irge-hidden-plans-v${PLAN_VERSION}`, maxRecords = 24;
  const EPS = 1e-6;
  const roomKinds = new Set(['living','kitchen','bed','bath','utility','hall']);
  const inMemory = new WeakMap();
  const durableKeys = new WeakMap();
  const sessionStore = new Map();

  function numeric(value, min, max, field, whole = false, optional = false) {
    if (optional && (value == null || value === '')) return null;
    const n = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(n) || n < min || n > max || whole && !Number.isInteger(n)) throw RangeError(field);
    return n;
  }

  function normalize(raw = {}, opts = {}) {
    const area = numeric(raw.area,45,240,'area'), bed = numeric(raw.bed,1,5,'bed',true),
      bath = numeric(raw.bath,1,3,'bath',true);
    if (raw.utility != null && typeof raw.utility !== 'boolean') throw RangeError('utility');
    const maxWidth = numeric(opts.width ?? raw.width,1,100,'width',false,true),
      maxDepth = numeric(opts.depth ?? raw.depth,1,100,'depth',false,true),
      tolerance = opts.areaTolerance == null ? Math.min(10, area*.05) : numeric(opts.areaTolerance,0,25,'areaTolerance');
    if (opts.allowRotation != null && typeof opts.allowRotation !== 'boolean') throw RangeError('allowRotation');
    const allowRotation = opts.allowRotation === true && maxWidth !== null && maxDepth !== null;
    const brief = { area, bed, bath, utility: raw.utility === true };
    const key = JSON.stringify([PLAN_VERSION,area,bed,bath,brief.utility,maxWidth,maxDepth,allowRotation]);
    return { brief, maxWidth, maxDepth, allowRotation, tolerance, key,
      limit: opts.limit == null ? 5 : numeric(opts.limit,1,5,'limit',true) };
  }

  function exactRequirements(p, intent, tolerance) {
    const b = intent.brief, count = kind => p.rooms.filter(r => r.t === kind).length;
    return Math.abs(p.area-b.area) <= tolerance + EPS && count('bed') === b.bed && count('bath') === b.bath &&
      count('utility') === Number(b.utility) &&
      within(p,intent);
  }

  function within(p,i){
    const ok=(w,d)=>(w===null||p.width<=w+EPS)&&(d===null||p.depth<=d+EPS);
    return ok(i.maxWidth,i.maxDepth)||i.allowRotation&&ok(i.maxDepth,i.maxWidth);
  }
  function bounds(i,turn=false){return turn&&i.allowRotation?{width:i.maxDepth,depth:i.maxWidth}:{width:i.maxWidth,depth:i.maxDepth};}

  function review(p) {
    if (!p || p.schema !== 'shanyraq.concept/1' || !Array.isArray(p.rooms) || !Array.isArray(p.openings) ||
      p.rooms.length < 5 || p.rooms.length > 14 || p.openings.length !== p.rooms.length ||
      ![p.width,p.depth,p.area,p.height,p.lW,p.xr].every(x => typeof x === 'number' && Number.isFinite(x) && x > 0) ||
      p.width > 100 || p.depth > 100 || p.area < 45-EPS || p.area > 240+EPS || p.height > 10 || p.xr <= p.lW ||
      Math.abs(p.width*p.depth-p.area) > 1e-4) return false;
    if (!p.rooms.every(r => r && roomKinds.has(r.t) && typeof r.n === 'string' && r.n.length < 40 && /^[\p{L}\p{N} -]+$/u.test(r.n) &&
      typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) &&
      [r.x,r.y,r.w,r.d,r.area].every(x => typeof x === 'number' && Number.isFinite(x)) && Math.abs(r.w*r.d-r.area)<1e-4)) return false;
    if(engine.isCross?.(p))return reviewCross(p);
    if (['hall','living','kitchen'].some(t => p.rooms.filter(r=>r.t===t).length !== 1)) return false;
    if (engine.audit(p).length) return false;
    const hall = p.rooms.findIndex(r => r.t === 'hall'), h = p.rooms[hall];
    if (Math.abs(h.x-p.lW)>EPS || Math.abs(h.x+h.w-p.xr)>EPS || Math.abs(h.y)>EPS || Math.abs(h.d-p.depth)>EPS) return false;
    const served = new Set(); let entry = false;
    for (const o of p.openings) {
      if (!o || !Array.isArray(o.rooms) || ![o.fixed,o.from,o.to,o.height].every(x=>typeof x==='number'&&Number.isFinite(x)) ||
        o.to-o.from < .40 || o.height<=0 || o.height>p.height) return false;
      if (o.kind === 'entrance') {
        if (entry || o.axis!=='x' || Math.abs(o.fixed)>EPS || o.rooms.length!==1 || o.rooms[0]!==hall ||
          o.from<h.x-EPS || o.to>h.x+h.w+EPS) return false;
        entry = true; continue;
      }
      const i = o.rooms[0], r = p.rooms[i];
      if (o.kind!=='interior' || o.axis!=='y' || o.rooms.length!==2 || o.rooms[1]!==hall || !Number.isInteger(i) ||
        !r || i===hall || served.has(i) || o.from<r.y-EPS || o.to>r.y+r.d+EPS) return false;
      const bordersHall = Math.abs(o.fixed-h.x)<EPS && Math.abs(o.fixed-r.x-r.w)<EPS ||
        Math.abs(o.fixed-h.x-h.w)<EPS && Math.abs(o.fixed-r.x)<EPS;
      if (!bordersHall) return false;
      served.add(i);
    }
    return entry && served.size===p.rooms.length-1 && engine.bathZoning(p).ok;
  }

  function reviewCross(p){
    const R=p.rooms,H=R.flatMap((r,i)=>r.t==='hall'?[i]:[]),count=t=>R.filter(r=>r.t===t).length;
    if(H.length!==2||count('living')!==1||count('kitchen')!==1||count('bath')!==2||count('utility')!==0||
      count('bed')<2||count('bed')>4||engine.audit(p).length)return false;
    const [v,s]=H,vest=R[v],hall=R[s],eq=(a,b)=>Math.abs(a-b)<EPS;
    if(!eq(vest.x,p.lW)||!eq(vest.x+vest.w,p.xr)||!eq(vest.y,0)||vest.w<1.4||hall.d<1.26||
      !eq(hall.x,0)||!eq(hall.w,p.width)||!eq(hall.y,vest.d))return false;
    const seen=new Set();
    for(const [idx,o] of p.openings.entries()){
      if(!o||!Array.isArray(o.rooms)||!['x','y'].includes(o.axis)||
        ![o.fixed,o.from,o.to,o.height].every(Number.isFinite)||o.to-o.from<.75||o.height<1.9||o.height>p.height)return false;
      if(!idx){
        if(o.kind!=='entrance'||o.axis!=='x'||!eq(o.fixed,0)||o.rooms.length!==1||o.rooms[0]!==v||
          o.from<vest.x-EPS||o.to>vest.x+vest.w+EPS)return false;
        continue;
      }
      const [a,b]=o.rooms;
      if(o.kind!=='interior'||o.rooms.length!==2||![a,b].every(i=>Number.isInteger(i)&&R[i])||a===b||
        seen.has(a)||!H.includes(b)||a===s||a===v&&b!==s)return false;
      const border=engine.crossBorder(R[a],R[b]);
      if(!border||o.axis!==border.axis||!eq(o.fixed,border.fixed)||o.from<border.from+.12-EPS||o.to>border.to-.12+EPS)return false;
      seen.add(a);
    }
    return seen.size===R.length-1&&seen.has(v)&&engine.bathZoning(p).ok;
  }

  function cleanGenerated(p) {
    return {
      schema: p.schema, source: 'procedural', variant: p.variant, ...(p.layout?{layout:p.layout}:{}),
      area:p.area,width:p.width,depth:p.depth,height:p.height,lW:p.lW,xr:p.xr,
      rooms:p.rooms.map(({t,n,color,x,y,w,d,area})=>({t,n,color,x,y,w,d,area})),
      openings:p.openings.map(({kind,axis,fixed,from,to,height,rooms})=>({kind,axis,fixed,from,to,height,rooms:[...rooms]})),
    };
  }

  function getStorage(opts) {
    try {
      const store = Object.hasOwn(opts,'storage') ? opts.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
      return store && typeof store.getItem === 'function' && typeof store.setItem === 'function' ? store : null;
    }
    catch { return null; }
  }

  function readStore(storage) {
    if (!storage) return sessionStore;
    if (inMemory.has(storage)) return inMemory.get(storage);
    let raw;
    try { raw = storage.getItem(storageKey); } catch { raw = null; }
    let saved;
    try { if (typeof raw === 'string' && raw.length <= 600000) saved = JSON.parse(raw); } catch { saved = null; }
    const map = new Map();
    if (saved?.version === PLAN_VERSION && Array.isArray(saved.entries)) {
      for (const rec of saved.entries.slice(-maxRecords)) {
        if (!rec || typeof rec.key !== 'string' || rec.key.length > 110 || !Array.isArray(rec.plans) || rec.plans.length<1 || rec.plans.length>5) continue;
        map.set(rec.key,rec.plans.filter(p=>review(p)&&[0,1,2,3,4].includes(p.variant)).map(cleanGenerated));
      }
    }
    inMemory.set(storage,map); durableKeys.set(storage,new Set(map.keys())); return map;
  }

  function remember(store, storage, key, plans) {
    store.delete(key); store.set(key,plans);
    while (store.size>maxRecords) store.delete(store.keys().next().value);
    if (storage) try {
      storage.setItem(storageKey,JSON.stringify({version:PLAN_VERSION,entries:[...store].map(([key,plans])=>({key,plans}))}));
      durableKeys.set(storage,new Set(store.keys())); return true;
    } catch { durableKeys.get(storage).delete(key); /* Session-only fallback. */ }
    return false;
  }

  function resolve(brief, opts = {}) {
    const intent = normalize(brief,opts), b = intent.brief, storage = getStorage(opts), store = readStore(storage), archive=opts.archive;
    const row = (p, id, source) => ({ id, plan:engine.labelBathZones(p), source, deltaArea:p.area-b.area });
    const ephemeralRows = (plans, source, key = intent.key) => plans.map(p=>row(cleanGenerated(p),`local:${key}:${p.variant+1}`,source));
    function result(origin, rows, cacheScope=null) {
      const seen=new Set();
      rows=rows.filter(({plan:p})=>{
       const k=p.rooms.map(r=>[r.t,r.x,r.y,r.w,r.d].map(v=>typeof v==='number'?v.toFixed(3):v).join(',')).sort().join('|');
       if(seen.has(k))return false;seen.add(k);return true;
      }).slice(0,intent.limit);
      return { origin, rows, plans:rows.map(x=>x.plan), key:intent.key, areaTolerance:intent.tolerance, cacheScope };
    }
    if (!opts.forceGenerate) {
      const saved = (opts.initialOnly?[]:archive?archive.get(intent.key):(store.get(intent.key)||[])).filter(p=>review(p)&&exactRequirements(p,intent,0));
      if (saved.length) return result('cache',ephemeralRows(saved,'cache'),archive?'server':durableKeys.get(storage)?.has(intent.key)?'local':'session');
      let seedRows,hybrids;
      if(archive){
       const all=archive.catalogue(intent).filter(r=>review(r.plan)&&exactRequirements(r.plan,intent,intent.tolerance));
       seedRows=all.filter(r=>r.source==='procedural').map(r=>row(r.plan,r.id,'procedural'));
       hybrids=all.filter(r=>r.source==='hybrid').map(r=>row(r.plan,r.id,'hybrid'));
      }else{
       const cap=intent.allowRotation?Math.max(intent.maxWidth,intent.maxDepth):null;
       const seeds=catalogue.search({...b,width:cap??intent.maxWidth,depth:cap??intent.maxDepth,limit:12}).matches;
       seedRows=seeds.filter(r=>review(r.plan)&&exactRequirements(r.plan,intent,intent.tolerance)).map(r=>row(r.plan,r.id,'procedural'));
       hybrids=loadHybrid().filter(p=>review(p)&&exactRequirements(p,intent,intent.tolerance)).map(p=>row(p,p.catalogueId,'hybrid'));
      }
      // For equal area errors alternate media families when possible. An exact
      // fit still stays ahead of a near size match regardless of provenance.
      const seedOrder=new Map(seedRows.map((r,i)=>[r.id,i]));
      const hybridOrder=new Map(hybrids.map((r,i)=>[r.id,i]));
      const tie=r=>r.source==='hybrid'?1+2*hybridOrder.get(r.id):2*seedOrder.get(r.id);
      const quality=new Map([...seedRows,...hybrids].map(r=>[r.id,engine.bathZoning(r.plan).score]));
      const sorted = [...seedRows,...hybrids].sort((a,b)=>Math.abs(a.deltaArea)-Math.abs(b.deltaArea)||
        (b.plan.rooms.filter(r=>r.t==='bath').length>1?quality.get(a.id)-quality.get(b.id):0)||tie(a)-tie(b)||a.id.localeCompare(b.id));
      const previous = (opts.initialOnly?[]:archive?archive.nearby(intent):[...store]).filter(([key])=>key!==intent.key).flatMap(([key,plans])=>
        ephemeralRows(plans.filter(p=>review(p)&&exactRequirements(p,intent,intent.tolerance)),'cache',key)
          .map(r=>({...r,cacheScope:archive?'server':durableKeys.get(storage)?.has(key)?'local':'session'})));
      const shortlist = [...sorted,...previous].sort((a,b)=>Math.abs(a.deltaArea)-Math.abs(b.deltaArea));
      if (shortlist.length) return shortlist[0].source==='cache'
        ? result('cache',shortlist,shortlist[0].cacheScope) : result('catalogue',shortlist);
    }
    if(opts.searchOnly)return result('unavailable',[]);
    const fresh = [];
    for (const variant of [0,1,2,3,4]) {
      try {
        const p = engine.generate(b,variant,0,bounds(intent,variant%2===1));
        if (review(p)&&exactRequirements(p,intent,0)) fresh.push(cleanGenerated(p));
      } catch { /* A failed geometry attempt must not enter the store. */ }
    }
    if (!fresh.length) return result('unavailable',[]);
    const saved=archive?archive.put(intent,fresh):remember(store,storage,intent.key,fresh);
    return result('generated',ephemeralRows(fresh,'generated'),saved?(archive?'server':'local'):'session');
  }

  return Object.freeze({resolve, normalize, exactRequirements, review, bounds, storageKey, planVersion:PLAN_VERSION});
})();

if (typeof module !== 'undefined' && module.exports) module.exports = IRGEMatch;
