const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),brief=require('./brief.js');
const IRGEOffer=require('./unique-offer.js');
const IRGEMatch=require('./match-cache.js');
const E=require('./engine.js'),key='shanyraq-brief-v1',record={family:4,area:120,bed:3,bath:2,utility:false};
function open(storage){
 const nodes=new Map(),ev={};
 function node(){return {dataset:{},style:{},value:'',append(){},replaceChildren(){},addEventListener(){},focus(){},setAttribute(){},insertAdjacentHTML(){},classList:{remove(){}},getContext(){return null;},hidden:true,showModal(){this.open=true;},close(){this.open=false;}};}
 function get(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}
 get('view').parentElement=node();
 const btns=[0,1,2].map(v=>({dataset:{v},setAttribute(){},querySelector(){return node();}}));
 const document={body:{dataset:{}},documentElement:{dataset:{}},getElementById:get,createElement:node,querySelectorAll:()=>btns,addEventListener:(k,f)=>(ev[k]??=[]).push(f),dispatchEvent:e=>(ev[e.type]??[]).forEach(fn=>fn(e))};
 const context=vm.createContext({...E,...brief,IRGEMatch,IRGEOffer,document,window:{scrollTo(){},matchMedia:()=>({matches:true})},
  location:{search:''},URLSearchParams,IRGECinema:require('./cinema-demo.js'),
  localStorage:{getItem:k=>storage[k]??null,setItem:(k,v)=>storage[k]=v},Event:class{constructor(type){this.type=type;}},clearTimeout(){},cancelAnimationFrame(){}});
 for(const name of ['app.js','assistant.js'])vm.runInContext(fs.readFileSync(name,'utf8'),context);
 return {select:i=>btns[i].onclick(),selected:()=>vm.runInContext('selected',context),submit:p=>document.dispatchEvent({type:'shanyraq:ready',detail:p})};
}
const s={[key]:JSON.stringify(record)};
let a=open(s);assert.equal(a.selected(),0);a.select(2);assert.equal(JSON.parse(s[key]).variant,2);
a=open(s);assert.equal(a.selected(),2);assert.equal(JSON.parse(s[key]).area,120);
const invalid={[key]:JSON.stringify({...record,variant:44})};assert.equal(open(invalid).selected(),0);
a.submit({...record,area:150});assert.equal(a.selected(),0);assert.equal(JSON.parse(s[key]).variant,0);assert.equal(JSON.parse(s[key]).area,150);
const no={};a=open(no);a.select(1);assert.equal(no[key],undefined);
console.log('Chosen variant restores in a fresh runtime; legacy, invalid bookmark and sample all handled.');
