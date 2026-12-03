'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pack}=require('../viewer/source/package-viewer.cjs');
const {sha256,verifySpec}=require('../viewer/source/contract.cjs');

const releasePilot={
  hash:'f27ff489ac55a05b3938f338a6958a1b8a0bbc1219ede24e31ac51b9ce67ee6c',
  specSha256:'ac41c6d15bbe5c70287df51d2e2044f34568959b1d307b6e1443f7ea5ce1bc96',
  assets:{
    'baked.glb':['base','4e0da0537715f74b5bd0770df6d1a096626117e527b74ebba20fc88bf84f9cca'],
    'roof.glb':['roof','237280443c6b32a30d83046f09bb6bfdf1b638818a063ca5df8a10f36403fa65'],
    'illumination.png':['atlas','3b5159b00d475bcb2bd15f3a4ffd6cc470da2b039ec46a820f652832e5e67407'],
  },
};

const pilot4={
  hash:'169c9fd785c4d54d0c6116f25dd1579a80d27e3f45962918fb51a0abfcbffed8',
  specSha256:'bd832d4e89d6343f32d58a151172a2f939c956d3ed066ff2a68d1fe00f62c09a',
  assets:{
    'baked.glb':['base','1e4f68153fc4b45067e32782be6ae020d439379edbfd0b4d259e4aab180eedaa'],
    'roof.glb':['roof','169639aacb87e09c0fdd14d20985185ce3f273966de74250a18540eb2c5630ae'],
    'illumination.png':['atlas','e80000a8bd1e16340657f7b44c0df266af866581a0c52d1c35edbb48952a4700'],
  },
};

function extract(html,id) {
  const marker='id="'+id+'">';
  const start=html.indexOf(marker);
  assert(start>=0,'Missing '+id);
  const end=html.indexOf('</script>',start+marker.length);
  assert(end>=0,'Unclosed '+id);
  return html.slice(start+marker.length,end).trim();
}

async function materializePilot(source,dir,{hash,specSha256,assets}) {
  const read=name=>fs.readFile(path.join(source,name));
  const [house,html]=await Promise.all([read('house-spec.json'),read('offline-demo.html').then(bytes=>bytes.toString('utf8'))]);
  const spec=JSON.parse(house);
  await verifySpec(spec,hash);
  assert.equal(await sha256(house),specSha256);
  assert.deepEqual(JSON.parse(extract(html,'house-data')),spec);
  const files={};
  const payloads={};
  for(const [name,[id,hash]] of Object.entries(assets)) {
    const value=extract(html,'asset-'+id);
    const encoded=/^data:[^;]+;base64,([A-Za-z0-9+/]+=*)$/.exec(value);
    assert(encoded,'Malformed embedded '+name);
    const bytes=Buffer.from(encoded[1],'base64');
    assert.equal(await sha256(bytes),hash,name+' differs from the pinned research asset');
    payloads[name]=bytes;
    files[name]=hash;
  }
  const manifest={schema:'irge.house-assets/1',houseSpecSchema:'irge.house-spec/1',
    geometryVersion:'irge-pano-geometry-v1',geometryHash:hash,specSha256,files};
  await fs.mkdir(dir,{recursive:true});
  await Promise.all(Object.entries({...payloads,'house-spec.json':house,'house-assets.json':JSON.stringify(manifest,null,2)+'\n'})
    .map(([name,value])=>fs.writeFile(path.join(dir,name),value)));
}

async function main() {
  const [frozenPitch,pilotInput,destination,pilot4Input]=process.argv.slice(2);
  assert(frozenPitch&&pilotInput&&destination,
    'Usage: node integration/package-competition.cjs <frozen pitch HTML> <Pilot 3 factory-1> <new output folder> [Pilot 4 demo]');
  const root=path.resolve(destination);
  const offline=path.resolve(__dirname,'../dist/offline');
  await fs.mkdir(root);
  await fs.mkdir(path.join(root,'houses'));
  const pitch=await fs.readFile(frozenPitch);
  assert(pitch.includes('<body data-pitch-start="true">'),'Expected the frozen standalone pitch');
  await fs.writeFile(path.join(root,'pitch.html'),pitch);
  const menu=await fs.readFile(path.join(__dirname,'offline-competition.html'),'utf8');
  await fs.writeFile(path.join(root,'index.html'),menu.replace('<!-- PILOT4 -->',pilot4Input?
    '<p><a href="./research/IRGE-163.63.html">Посмотреть планировку 163,63 м²</a> · Pilot 4.</p>':''));
  for(const area of [96,118,160]) for(const quality of ['PBR','Reference']) {
    const name='IRGE-'+area+'-'+quality+'.html';
    await fs.copyFile(path.join(offline,name),path.join(root,'houses',name));
  }
  const scratch=path.resolve(__dirname,'../dist/pilot3-published');
  await materializePilot(pilotInput,scratch,releasePilot);
  await pack('factory',scratch,path.join(root,'research','IRGE-155.66.html'));
  if(pilot4Input) {
    const source=path.resolve(__dirname,'../dist/pilot4-verified');
    await materializePilot(pilot4Input,source,pilot4);
    await pack('factory',source,path.join(root,'research','IRGE-163.63.html'));
  }
  console.log(root);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
