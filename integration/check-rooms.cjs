'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createNavigation}=require('../viewer/source/navigation.cjs');
const {inspectGLB}=require('../viewer/source/contract.cjs');

for(const folder of process.argv.slice(2)) {
  const spec=JSON.parse(fs.readFileSync(path.join(folder,'house-spec.json'),'utf8'));
  const model=fs.readFileSync(path.join(folder,'baked.glb'));
  const gltf=inspectGLB(model.buffer.slice(model.byteOffset,model.byteOffset+model.byteLength));
  const boxes=gltf.nodes.filter(node=>node.extras?.irgeCollider===true).flatMap(node=>{
    const [tx,ty,tz]=node.translation,[sx,sy,sz]=node.scale;
    return ty-sy<1.54&&ty+sy>.12?[{x:tx-sx,y:-tz-sz,w:2*sx,d:2*sz}]:[];
  });
  const nav=createNavigation(spec,boxes,{roomFraming:true});
  const architecture=createNavigation(spec,[],{roomFraming:true});
  const approaches=[[1,0],[-1,0],[0,1],[0,-1]];
  let furnitureTested=0;
  for(const box of boxes) {
    const target=[box.x+box.w/2,box.y+box.d/2];
    if(nav.roomAt(target)<0||architecture.blocked(...target)) continue;
    for(const [x,y] of approaches) {
      const from=[target[0]+x*(box.w/2+.4),target[1]+y*(box.d/2+.4)];
      if(nav.roomAt(from)!==nav.roomAt(target)||nav.blocked(...from)) continue;
      const dx=target[0]-from[0],dy=target[1]-from[1];
      const clear=architecture.move(from,dx,dy);
      if(Math.hypot(clear[0]-target[0],clear[1]-target[1])>.001) continue;
      const stopped=nav.move(from,dx,dy);
      assert(Math.hypot(stopped[0]-target[0],stopped[1]-target[1])>.13,'Walking stops at baked furniture');
      assert(!nav.blocked(...stopped),'Walking remains outside the obstacle');
      furnitureTested++;
      break;
    }
  }
  assert(furnitureTested>0,'Test at least one furniture approach independent of architectural walls');
  const count=spec.p.rooms.length;
  for(const [i,room] of spec.p.rooms.entries()) {
    const shot=nav.pose(i);
    assert(shot&&nav.roomAt(shot.slice(0,2))===i&&!nav.blocked(...shot),room.n+' has a clear camera');
    if(room.t!=='hall') {
      const ahead=[shot[0]+Math.sin(shot[2])*.85,shot[1]+Math.cos(shot[2])*.85];
      assert.equal(nav.roomAt(ahead),i,room.n+' has a clear heading into the room');
    }
    for(let j=-1;j<count;j++) if(i!==j) {
      const route=nav.path(nav.pose(j).slice(0,2),i);
      assert.deepEqual(route?.at(-1),shot.slice(0,2),`route ${j} → ${i}`);
      for(let k=1;k<route.length;k++) {
        const [a,b]=[route[k-1],route[k]],steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.025);
        for(let tick=0;tick<=steps;tick++) {
          const t=tick/steps;
          assert(!nav.blocked(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t),`route ${j} → ${i} stays clear`);
        }
      }
    }
  }
  console.log(`${spec.brief.area} m² · ${count} safe viewpoints · ${count*count} collision-checked routes · ${furnitureTested} furniture approach checks`);
}
