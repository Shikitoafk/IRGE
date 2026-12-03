const A=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {randomUUID}=require('node:crypto'),brief=require('./brief');
const offer=require('./unique-offer');
const saved=new Map(),els=new Map(),events={},requests=[],failures=[],opened=[];
const el=()=>({hidden:false,dataset:{},children:[],value:'',addEventListener(){},setAttribute(){},
 focus(){},append(v){this.children.push(v)},replaceChildren(...vs){this.children=vs},
 querySelector(){return el()},close(){this.open=false},showModal(){this.open=true}});
const get=id=>{if(!els.has(id))els.set(id,el());return els.get(id)};
const b={family:4,area:120,bed:3,bath:2,utility:false};
const {matchResponse}=require('./server.cjs');
const fail=()=>{throw Error('private storage detail')}, encode=extra=>JSON.stringify({brief:b,...extra});
A.deepEqual(matchResponse('{',null,null,fail),[422,{error:'Invalid plan request'}]);
A.equal(matchResponse(encode({brief:{...b,bed:400}}),null,null,fail)[0],422);
A.equal(matchResponse(encode({options:null}),null,null,fail)[0],422);
A.deepEqual(matchResponse(encode({}),null,null,fail),[503,{error:'Plan service temporarily unavailable'}]);
const [noFitStatus,noFit]=matchResponse(encode({options:{width:3,depth:3}}));
A.equal(noFitStatus,200);A.equal(noFit.origin,'unavailable');
const ctx={...brief,crypto:{randomUUID},window:{scrollTo(){}},location:{search:''},URLSearchParams,IRGECinema:require('./cinema-demo.js'),
 document:{getElementById:get,createElement:el,addEventListener:(k,f)=>events[k]=f,body:{dataset:{}},documentElement:{dataset:{planServer:'enabled'}}},
 localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
 stopReveal(){},regenerate(){},selectMode(){},selected:0,yaw:0,elevation:0,zoom:1,options:[1,2,3,4,5],
 applyMatch(x){if(!x.plans.length)return false;opened.push(x);return true},
 fetch:async(_,opts)=>{const r=JSON.parse(opts.body);requests.push(r);const status=failures.shift()||200;
  return {status,ok:status===200,json:async()=>offer.resolve(r.brief,{...r.options,requestId:r.requestId})}}};
vm.runInNewContext(fs.readFileSync(__dirname+'/assistant.js','utf8'),ctx);
const settle=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 failures.push(500);
 events['shanyraq:ready']({detail:b});await settle();
 A.equal(opened.length,0); A.match(get('chatProgress').textContent,/временно недоступен/);
 A.equal(JSON.parse(saved.values().next().value).requestId,requests[0].requestId);
 A.equal(get('choices').children[0].textContent,'Повторить подбор');
 get('choices').children[0].onclick();await settle();
 A.equal(requests[0].requestId,requests[1].requestId);A.equal(opened[0].plans.length,5);
 failures.push(500);get('chatInput').value='140 м²';get('chatForm').onsubmit({preventDefault(){}});await settle();
 A.notEqual(requests[1].requestId,requests[2].requestId);A.equal(opened.length,1);A.equal(get('drawing').hidden,false);
 failures.push(422);get('choices').children[0].onclick();await settle();
 A.equal(get('choices').children[0].textContent,'Уточнить параметры');
 A.equal(requests[2].requestId,requests[3].requestId);A.equal(get('drawing').hidden,false);
 console.log('Assistant: transient 500 keeps prior drawing and brief; retry preserves ID and returns five; 422 is actionable.');
})().catch(e=>{console.error(e);process.exitCode=1});
