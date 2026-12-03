'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {verifySpec,inspectGLB,readSelection,sha256} = require('./contract.cjs');
const {createNavigation,entrance} = require('./navigation.cjs');

const base=path.join(__dirname,'examples');

async function check(dirname) {
  const read=name=>fs.readFileSync(path.join(base,dirname,name));
  const spec=JSON.parse(read('house-spec.json'));
  await verifySpec(spec,spec.hash);
  const changed=structuredClone(spec);
  changed.p.openings[0].from+=.1;
  await assert.rejects(verifySpec(changed,spec.hash),/geometry hash/);
  const badWall=structuredClone(spec);
  badWall.walls[0].x+=.1;
  await assert.rejects(verifySpec(badWall,spec.hash),/wall geometry/);

  const nav=createNavigation(spec);
  const door=entrance(spec.p);
  const start=nav.pose(-1).slice(0,2);
  const into=door.at(.9),out=door.at(-.7);
  assert.deepEqual(nav.move(out,into[0]-out[0],into[1]-out[1]).map(n=>n.toFixed(5)),into.map(n=>n.toFixed(5)));
  const solid=spec.p.openings[0].to+.48;
  const stopped=nav.move([solid,-.8],0,3);
  assert(stopped[1]<-.13,'Exterior wall stops a long movement step');
  const moveAlong=nav.move(stopped,.40,.25);
  assert(moveAlong[0]>stopped[0]+.36&&moveAlong[1]<0,'Camera slides along exterior wall');
  const custom=createNavigation(spec,[{x:into[0]-.23,y:into[1],w:.46,d:.60}]);
  assert(custom.move([into[0],into[1]-.4],0,1.4)[1]<into[1]-.1,'Exported furniture collider stops camera');
  for(const [i,r] of spec.p.rooms.entries()) {
    const pose=nav.pose(i).slice(0,2);
    assert(!nav.blocked(...pose),`Clear room spawn for ${r.n}`);
    assert.equal(nav.roomAt(pose),i);
    const route=nav.path(start,i);
    assert.deepEqual(route.at(-1),pose);
    for(let j=1;j<route.length;j++) {
      const a=route[j-1],b=route[j];
      for(let k=0;k<=40;k++) {
        const t=k/40;
        assert(!nav.blocked(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t),`Clear guided route to ${r.n}`);
      }
    }
  }

  const binary=new Map(),asset={schema:'irge.house-assets/1'};
  for(const [role,name] of Object.entries({model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'})) {
    const data=read(name),url=`/api/house-assets/${spec.hash}/${name}`;
    if(role!=='illumination') inspectGLB(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
    binary.set(url,data);
    asset[role]={url,sha256:await sha256(data),byteLength:data.length};
  }
  const selection={status:'asset',geometryVersion:'irge-pano-geometry-v1',geometryHash:spec.hash,houseSpec:spec,asset};
  const fetchFile=async url=>new Response(binary.get(url));
  const bundle=await readSelection(selection,spec.hash,undefined,fetchFile);
  assert.equal(bundle.house,spec);
  const mutated=Buffer.from(binary.get(asset.roof.url));
  mutated[mutated.length-1]^=1;
  binary.set(asset.roof.url,mutated);
  await assert.rejects(readSelection(selection,spec.hash,undefined,fetchFile),/digest mismatch/);
  const other=structuredClone(selection);
  other.asset.model.url='/api/house-assets/'+ '0'.repeat(64)+'/baked.glb';
  await assert.rejects(readSelection(other,spec.hash,undefined,fetchFile),/Invalid 3D asset descriptor/);
  console.log(`${spec.brief.area} m²: canonical hash, shell, doors, every guide route, asset digests and rejection of tampering`);
}

(async()=>{for(const dirname of fs.readdirSync(base)) await check(dirname);})()
  .catch(error=>{console.error(error);process.exitCode=1;});
