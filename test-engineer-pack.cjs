const A=require('node:assert/strict'),{writeFileSync}=require('node:fs'),E=require('./engine'),P=require('./engineer-pack');
const p=E.generate({area:120,bed:3,bath:2,utility:false});
const list=P.files({...p,privatePhoto:'must-not-export',contact:'must-not-export'},{drawing:'<svg xmlns="http://www.w3.org/2000/svg"/>',model:E.obj(p,false)});
A.equal(list.length,5);
const payload=JSON.parse(list[4][1]);A.equal(payload.rooms.length,p.rooms.length);A.equal(payload.openings.length,p.openings.length);
A(!list.some(x=>x[1].includes('must-not-export')));
const zip=P.zip(list);A.equal(new DataView(zip.buffer).getUint32(0,true),0x04034b50);
if(process.argv[2])writeFileSync(process.argv[2],zip);
console.log('Engineer export contains only selected geometry, plan, mesh, room list and notes.');
