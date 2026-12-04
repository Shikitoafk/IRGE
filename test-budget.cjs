'use strict';
const A=require('node:assert/strict'),B=require('./budget.js'),E=require('./engine.js'),Pack=require('./engineer-pack');
const fs=require('node:fs'),vm=require('node:vm');
const plan={area:120,width:10,depth:12,height:2.75};
 A.equal(B.areaEstimate(300_000,plan),36_000_000);
 A.equal(B.areaEstimate(null,plan),null);
 A.equal(B.areaEstimate(300_000,{...plan,width:11}),null);
const quoted={ceiling:18_000_000,city:'  Астана  ',scope:'warm-shell',material:'gasblock',materialsLow:'62000',materialsHigh:110_000,laborLow:30_000,laborHigh:58_000};
const normalized=B.normalize(quoted);A.equal(normalized.city,'Астана');A.equal(normalized.materialsLow,62_000);
const result=B.estimate(quoted,plan);
A.deepEqual(result.q,{footprint:120,perimeter:44,height:2.75,grossFacade:121});
A.deepEqual(result.materials,[7_440_000,13_200_000]); A.deepEqual(result.labor,[3_600_000,6_960_000]);
A.deepEqual(result.total,[11_040_000,20_160_000]); A.equal(result.within,'overlap');
for(const [ceiling,classification] of [[11_039_999,'over'],[11_040_000,'overlap'],[20_159_999,'overlap'],[20_160_000,'within'],[null,'no-ceiling']]) A.equal(B.estimate({...quoted,ceiling},plan).within,classification);
for(const quotes of [{ceiling:15_000_000},{...quoted,city:''},{...quoted,scope:''},{...quoted,material:''},{...quoted,materialsHigh:null},{...quoted,laborLow:''}]){
 const r=B.estimate(quotes,plan);A.equal(r.status,'no-rates');A(!('total' in r));A.equal(r.q.footprint,120);
}
for(const bad of [{laborLow:59_000},{ceiling:0},{ceiling:true},{materialsLow:'0x10'},{materialsHigh:123.5},{laborLow:NaN},{city:42},{scope:'unknown'}])A.throws(()=>B.normalize({...quoted,...bad}));
A.equal(B.estimate(quoted,{...plan,width:11}).status,'no-plan');
A(B.astanaReference(normalized));A(!B.astanaReference({...normalized,scope:'turnkey'}));A(!B.astanaReference({...normalized,city:'Алматы'}));A(!B.astanaReference({...normalized,material:'block'}));
const state=new Map(),stash={getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
A(B.save(stash,{...quoted,secret:'discard'}));A(!state.get(B.key).includes('discard'));A.deepEqual(B.load(stash),normalized);
A(B.clear(stash));A.deepEqual(B.load(stash),B.blank());state.set(B.key,'{malformed');A.deepEqual(B.load(stash),B.blank());
const broken={getItem:()=>{throw Error('busy')},setItem:()=>{throw Error('quota')},removeItem:()=>{throw Error('busy')}};
A.equal(B.save(broken,quoted),false);A.deepEqual(B.load(broken),B.blank());A.equal(B.clear(broken),false);
const p=E.generate({area:120,bed:3,bath:2,utility:false}),doc=Pack.files({...p,budget:quoted,ceiling:quoted.ceiling,city:'dont-export-city'},{drawing:'<svg/>',model:E.obj(p,false)});
A(!doc.some(x=>/dont-export-city|18000000|62000/.test(x[1])));

// Exercise the same browser script included in the delivered HTML, without network.
function surface(initial=plan){
 const fields=Object.fromEntries(Object.keys(B.blank()).map(k=>[k,{name:k,value:''}]));
 const records=new Map(),docEvents={},published=[];
 function get(key){if(!records.has(key))records.set(key,{textContent:'',hidden:false,dataset:{},events:{},focus(){this.focused=true;},addEventListener(t,fn){this.events[t]=fn;}});return records.get(key);}
 get('budgetForm').elements={namedItem:k=>fields[k]};
 const ctx=vm.createContext({Intl,CustomEvent,localStorage:stash,options:[initial],selected:0,document:{getElementById:get,addEventListener:(t,fn)=>docEvents[t]=fn,dispatchEvent:e=>published.push(e)}});
 for(const f of ['budget.js','budget-ui.js'])vm.runInContext(fs.readFileSync(require.resolve('./'+f),'utf8'),ctx);
 return {fields,get,published,update:detail=>docEvents['irge:plan-rendered']({detail}),submit:()=>get('budgetForm').events.submit({preventDefault(){}}),edit(k,v){fields[k].value=v;get('budgetForm').events.input({target:fields[k]});}};
}
const x=surface();A(x.get('budgetStatus').textContent.includes('Добавьте ставки'));
x.get('budgetInputs').open=true;
for(const [k,v] of Object.entries(quoted))x.edit(k,String(v));x.submit();A(!x.get('budgetReport').hidden);
A.equal(x.get('budgetInputs').open,false);A(x.get('budgetGrandTotal').focused);
A.equal(x.published.at(-1).type,'irge:budget-change');A.equal(x.published.at(-1).detail.ceiling,18_000_000);
A(x.get('budgetGrandTotal').textContent.replace(/\D/g,'').includes('20160000'));A(!x.get('budgetReference').hidden);
const reload=surface();A(!reload.get('budgetReport').hidden);A.equal(reload.fields.city.value,'Астана');
reload.update({area:100,width:10,depth:10,height:2.72});A(reload.get('budgetGrandTotal').textContent.replace(/\D/g,'').includes('16800000'));
reload.edit('city','Алматы');A(reload.get('budgetReport').hidden);A.equal(reload.fields.materialsLow.value,'');A.equal(reload.published.at(-1).detail,null);reload.submit();
A(reload.get('budgetReference').hidden);A(reload.get('budgetStatus').textContent.includes('Добавьте ставки'));
reload.get('budgetClear').events.click();A.deepEqual(B.load(stash),B.blank());
console.log('Budget: split quote arithmetic, ceiling edges, no-rate fallback, locally stored/reloaded, plan switching, outdated quote reset, engineer export privacy.');
