'use strict';

const Plan = require('../../panorama-plan.js');
const Engine = require('../../engine.js');

const SPEC_SCHEMA = 'irge.house-spec/1';
const ASSET_SCHEMA = 'irge.house-assets/1';
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const files = {model:'baked.glb',roof:'roof.glb',illumination:'illumination.png'};
const coords = ['name','x','y','z','w','d','h'];

async function sha256(data) {
  if (!globalThis.crypto?.subtle) throw Error('Secure cryptography unavailable');
  const digest=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}

async function verifySpec(spec, expected, {legacy=false}={}) {
  const p=spec?.p;
  const correctSchema=spec?.schema===SPEC_SCHEMA&&spec.unit==='m'&&spec.levelCount===1;
  if ((!correctSchema&&!(legacy&&spec?.schema===undefined)) || !HASH.test(expected||'') ||
      spec.hash!==expected || !p || !Array.isArray(p.openings) ||
      !Array.isArray(p.rooms) || p.rooms.length<1 || p.rooms.length>48 ||
      ![p.width,p.depth,p.height].every(Number.isFinite) || p.width<=0 || p.depth<=0 || p.height<1.8 ||
      !Array.isArray(spec.walls) || !Array.isArray(spec.fixtures)) throw Error('Invalid HouseSpec');
  const actual=await sha256(new TextEncoder().encode(Plan.canonical(p)));
  if (actual!==expected) throw Error('HouseSpec does not match geometry hash');
  const source=Engine.mesh(p,false);
  if (source.length!==spec.walls.length || source.some((box,i)=>coords.some(key=>box[key]!==spec.walls[i]?.[key]))) {
    throw Error('HouseSpec wall geometry does not match plan');
  }
  if (spec.fixtures.some(box=>typeof box.name!=='string'||
      !coords.slice(1).every(key=>Number.isFinite(box[key]))||Math.min(box.w,box.d,box.h)<=0)) {
    throw Error('Invalid HouseSpec fixture');
  }
  return spec;
}

function inspectGLB(bytes) {
  const view=new DataView(bytes);
  if (view.byteLength<20 || view.getUint32(0,true)!==0x46546c67 || view.getUint32(4,true)!==2 ||
      view.getUint32(8,true)!==view.byteLength || view.getUint32(16,true)!==0x4e4f534a ||
      view.getUint32(12,true)>view.byteLength-20) throw Error('Invalid GLB 2.0');
  const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,view.getUint32(12,true))));
  if ([...(gltf.buffers||[]),...(gltf.images||[])].some(item=>item.uri&&!item.uri.startsWith('data:'))) {
    throw Error('Self-contained GLB required');
  }
  if (gltf.extensionsRequired?.some(name=>['KHR_draco_mesh_compression','EXT_meshopt_compression',
    'KHR_texture_basisu'].includes(name))) throw Error('GLB requires an unavailable decoder');
  return gltf;
}

async function readSelection(selection, expected, signal, fetchFile=fetch, onTransfer, expectedVersion) {
  if (selection?.status!=='asset' || selection.geometryVersion!==Plan.version ||
      selection.geometryHash!==expected || selection.asset?.schema!==ASSET_SCHEMA) {
    throw Error('No compatible 3D bundle for this selection');
  }
  const house=await verifySpec(selection.houseSpec,expected);
  const {offerId,jobId,assetVersion}=selection;
  const modelUrl=selection.asset.model?.url;
  const scoped=offerId!==undefined || (typeof modelUrl==='string' && modelUrl.startsWith('/api/pilot/'));
  if(scoped&&!(typeof offerId==='string'&&UUID.test(offerId)&&typeof jobId==='string'&&UUID.test(jobId)&&
      typeof assetVersion==='string'&&HASH.test(assetVersion)&&assetVersion===expectedVersion)) {
    throw Error('Invalid private scene identity');
  }
  const assetRoot=scoped?'/api/pilot/offers/'+offerId+'/jobs/'+jobId+'/assets/'+assetVersion:'/api/house-assets/'+expected;
  const descriptors=Object.entries(files).map(([role,name])=>{
    const file=selection.asset[role];
    if (!file || file.url!==assetRoot+'/'+name || !HASH.test(file.sha256||'') ||
        !Number.isInteger(file.byteLength) || file.byteLength<8 || file.byteLength>64*1024*1024) {
      throw Error('Invalid 3D asset descriptor');
    }
    return [role,file];
  });
  if (expectedVersion!==undefined || assetVersion!==undefined) {
    const identity=await sha256(new TextEncoder().encode(JSON.stringify([
      'irge.pbr-bundle/1',expected,...descriptors.map(([,file])=>file.sha256)
    ])));
    if (assetVersion!==identity || (expectedVersion!==undefined && expectedVersion!==identity)) {
      throw Error('Detailed scene asset version mismatch');
    }
  }
  const total=descriptors.reduce((sum,[,file])=>sum+file.byteLength,0);
  let received=0;
  onTransfer?.(received,total);
  const loaded=await Promise.all(descriptors.map(async ([role,file])=>{
    const response=await fetchFile(file.url,{signal,redirect:'error',credentials:'same-origin'});
    if(!response.ok) throw Error(`Asset unavailable: ${role}`);
    let bytes;
    if(onTransfer&&response.body?.getReader) {
      const reader=response.body.getReader();
      const output=new Uint8Array(file.byteLength);
      let offset=0;
      try {
        for(;;) {
          const {value,done}=await reader.read();
          if(done) break;
          if(offset+value.byteLength>output.byteLength) throw Error(`Asset length mismatch: ${role}`);
          output.set(value,offset);
          offset+=value.byteLength;
          received+=value.byteLength;
          onTransfer(received,total);
        }
        if(offset!==output.byteLength) throw Error(`Asset length mismatch: ${role}`);
        bytes=output.buffer;
      } catch(error) {
        void reader.cancel().catch(()=>{});
        throw error;
      } finally {reader.releaseLock();}
    } else {
      bytes=await response.arrayBuffer();
      received+=bytes.byteLength;
      onTransfer?.(received,total);
    }
    if(bytes.byteLength!==file.byteLength || await sha256(bytes)!==file.sha256) {
      throw Error(`Asset digest mismatch: ${role}`);
    }
    return [role,bytes];
  }));
  return {house,...(assetVersion&&{assetVersion}),...Object.fromEntries(loaded)};
}

module.exports={SPEC_SCHEMA,ASSET_SCHEMA,HASH,readSelection,verifySpec,inspectGLB,sha256};
