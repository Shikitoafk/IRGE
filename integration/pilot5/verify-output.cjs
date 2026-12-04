'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');

const [origin,input,target]=process.argv.slice(2);
const base=new URL(origin).origin;
assert(['127.0.0.1','[::1]','localhost'].includes(new URL(base).hostname),'Use the local Pilot 5 product');
assert(input&&target,'Pass the gallery evidence file and verification output');
const bytesHash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function request(path,body){
  const url=new URL(path,base);
  assert.equal(url.origin,base);
  const options=body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{};
  const reply=await fetch(url,{...options,signal:AbortSignal.timeout(30000)});
  assert.equal(reply.status,200,path);
  return reply;
}

async function main(){
  const old=JSON.parse(await fs.readFile(input,'utf8'));
  const offer=await (await request('/api/plans/match',{brief:{area:60,bed:2,bath:1,utility:false},
    options:{width:20,depth:20,allowRotation:false},requestId:old.requestId})).json();
  assert.equal(offer.reused,true);
  assert.equal(offer.key,old.offerKey);
  assert.deepEqual(offer.houseJobs.map(x=>x.geometryHash),old.expected);
  const recorded=[];
  const deadline=Date.now()+15*60*1000;
  for(const [index,row] of offer.rows.entries()){
    const selection={offerKey:offer.key,planId:row.id};
    const geometryHash=old.expected[index];
    let resolved;
    do{
      resolved=await (await request('/api/houses/resolve',selection)).json();
      assert.equal(resolved.geometryHash,geometryHash);
      assert.deepEqual(resolved.generation,old.generation[index]);
      if(resolved.status==='asset'&&resolved.preview?.status==='ready')break;
      if(resolved.status==='generation_failed')throw Error('Render failed for '+geometryHash);
      await delay(3500);
    }while(Date.now()<deadline);
    const {assetVersion,preview,asset}=resolved;
    assert.equal(resolved.status,'asset');
    assert.equal(preview.status,'ready');
    assert.equal(preview.geometryHash,geometryHash);
    assert.equal(preview.assetVersion,assetVersion);
    const checked={};
    for(const [role,descriptor] of Object.entries({...preview.images,model:asset.model,roof:asset.roof,illumination:asset.illumination})){
      const pathname=new URL(descriptor.url,base).pathname;
      assert(pathname.includes(geometryHash));
      if(role==='exterior'||role==='interior'){
        assert(pathname.includes(assetVersion));
        assert(pathname.endsWith(descriptor.sha256+'.webp'));
      }
      const reply=await request(descriptor.url),bytes=Buffer.from(await reply.arrayBuffer());
      assert.equal(bytes.length,descriptor.byteLength);
      assert.equal(bytesHash(bytes),descriptor.sha256);
      if(role==='exterior'||role==='interior')assert.equal(reply.headers.get('content-type'),'image/webp');
      checked[role]={sha256:descriptor.sha256,bytes:bytes.length};
    }
    recorded.push({geometryHash,assetVersion,checkpoint:resolved.generation,checked});
    await fs.writeFile(target+'.tmp',JSON.stringify({sameOffer:true,rows:recorded},null,2)+'\n',{flush:true});
    await fs.rename(target+'.tmp',target);
    console.log(index+1,geometryHash.substring(0,12),'exact PBR and preview pair verified');
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
