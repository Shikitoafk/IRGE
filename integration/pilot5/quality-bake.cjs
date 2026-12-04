'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createHash}=require('node:crypto');

const samples=[4,256];
const geometryHash='d8d8fef028515aa3b65d49759993843dd107a4dfb84e020b7ee4b4e0e7f85dd2';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const write=(dir,file,value)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(value,null,2)+'\n');

function blenderProcesses(){
  if(process.platform!=='win32')return [];
  const processes=execFileSync('powershell.exe',['-NoProfile','-Command',
    "Get-CimInstance Win32_Process -Filter \"Name = 'blender.exe'\" | Where-Object { $_.CommandLine -notmatch '(?:^|\\s)--version(?:\\s|$)' } | Select-Object -ExpandProperty ProcessId; exit 0"],
  {encoding:'utf8',windowsHide:true,timeout:5000});
  return processes.trim().split(/\s+/).filter(Boolean).map(Number);
}

function geometryFingerprint(bytes){
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  const end=20+bytes.readUInt32LE(12);
  const scene=JSON.parse(bytes.subarray(20,end).toString('utf8'));
  const buffer=bytes.subarray(end+8);
  const accessorDigests=scene.accessors.map(({bufferView,byteOffset,componentType,count,type,normalized})=>{
    const view=scene.bufferViews[bufferView];
    assert(view&&view.buffer===0);
    const start=view.byteOffset??0;
    return [byteOffset??0,componentType,count,type,!!normalized,view.byteStride??null,
      hash(buffer.subarray(start,start+view.byteLength))];
  });
  const meshLayout=scene.meshes.map(mesh=>mesh.primitives.map(({attributes,indices,mode})=>[attributes,indices,mode]));
  const nodeTransforms=scene.nodes.map(({mesh,children,translation,rotation,scale,matrix})=>
    [mesh,children,translation,rotation,scale,matrix]);
  return hash(JSON.stringify([accessorDigests,meshLayout,nodeTransforms,scene.scenes,scene.scene]));
}

async function main(blenderArg,releaseArg,specArg,outArg,mode){
  assert(blenderArg&&releaseArg&&specArg&&outArg,
    'Usage: quality-bake.cjs <Blender executable> <packaged Pilot 5> <exact HouseSpec> <output> [--resume]');
  const [blender,release,source,out]=[blenderArg,releaseArg,specArg,outArg].map(item=>path.resolve(item));
  assert(mode===undefined||mode==='--resume','Unknown option');
  assert(mode==='--resume'||!fs.existsSync(out),'Use a fresh output folder');
  const {validate}=require(path.join(release,'release/backend/house-spec.cjs'));
  const {createManifest}=require(path.join(release,'release/backend/house-assets.cjs'));
  const raw=fs.readFileSync(source),spec=validate(JSON.parse(raw));
  assert.equal(spec.hash,geometryHash,'Use the fifth confirmed Pilot 5 offer geometry');
  const exporter=path.join(release,'exporter','export_pbr.py');
  const assets=path.join(release,'textures','cc0-sources');
  assert.equal(blenderProcesses().length,0,'Another Blender job owns the render slot');
  const reports=mode==='--resume'?read(out,'quality-bake.json').reports:[];
  if(mode==='--resume'){
    assert.equal(reports.length,1,'Resume expects one intact control');
    const saved=reports[0],control=path.join(out,saved.directory??'4');
    assert.equal(saved.samples,4);
    assert(fs.readFileSync(path.join(control,'house-spec.json')).equals(raw));
    assert.deepEqual(createManifest(control,spec).files,saved.files);
  }else fs.mkdirSync(out,{recursive:true});
  for(const count of samples.slice(reports.length)){
    assert.equal(blenderProcesses().length,0,'Another Blender job owns the render slot');
    const target=path.join(out,String(count));
    const output=fs.existsSync(target)?fs.mkdtempSync(target+'-retry-'):target;
    if(output===target)fs.mkdirSync(output);
    const input=path.join(output,'house-spec.json');
    fs.writeFileSync(input,raw,{flag:'wx'});
    const log=fs.createWriteStream(path.join(output,'blender.log'));
    const child=spawn(blender,['-b','-t','4','--python-exit-code','1','-P',exporter,'--','project'],{
      cwd:path.dirname(exporter),windowsHide:true,stdio:['ignore','pipe','pipe'],
      env:{...process.env,IRGE_SPEC:input,IRGE_OUT:output,IRGE_RENDER_ASSETS:assets,IRGE_CUSTOMER_RENDER:'1',
        IRGE_CPU:'0',IRGE_FURNISH:'1',IRGE_ATLAS:'2048',IRGE_BAKE_SAMPLES:String(count),
        IRGE_TEXTURE_PROFILE:'full',IRGE_IMAGE_FORMAT:'WEBP',IRGE_DENOISE:'1'},
    });
    child.stdout.pipe(log,{end:false});
    child.stderr.pipe(log,{end:false});
    console.log(`Rendering ${count} GPU samples (PID ${child.pid})`);
    let reason;
    const stop=why=>{reason=why;child.kill();};
    const timer=setTimeout(()=>stop('Single quality control exceeded 12 minutes'),12*60*1000);
    const watchdog=setInterval(()=>{
      try {
        if(child.exitCode===null&&blenderProcesses().some(id=>id!==child.pid))stop('Another Blender process started');
      }catch{stop('Could not check GPU ownership');}
    },5000);
    const interrupt=()=>stop('Render cancelled');
    process.once('SIGINT',interrupt);
    process.once('SIGTERM',interrupt);
    try{
      const [code]=await once(child,'close');
      assert.equal(code,0,reason??`Blender failed. See ${output}`);
    }finally{
      clearTimeout(timer);
      clearInterval(watchdog);
      process.removeListener('SIGINT',interrupt);
      process.removeListener('SIGTERM',interrupt);
      log.end();
    }
    assert(fs.readFileSync(input).equals(raw));
    const report=read(output,'build-report.json');
    assert.equal(report.hash,geometryHash);
    assert.equal(report.atlas,2048);
    assert.equal(report.textureProfile,'full');
    assert.equal(report.samples,count);
    assert(report.customer&&report.lightmapMean>0&&['OPTIX','CUDA','HIP','ONEAPI'].includes(report.device));
    const meta={...createManifest(output,spec),renderer:'customer-pbr-v1',profile:'pbr'};
    write(output,'house-assets.json',meta);
    const geometry=Object.fromEntries(['baked.glb','roof.glb'].map(file=>
      [file,geometryFingerprint(fs.readFileSync(path.join(output,file)))]));
    reports.push({samples:count,directory:path.basename(output),device:report.device,atlas:report.atlas,textureProfile:report.textureProfile,
      bakeMs:report.bakeMs,totalMs:report.totalMs,lightmapMean:report.lightmapMean,geometry,files:meta.files});
    write(out,'quality-bake.json',{geometryHash,specSha256:hash(raw),reports});
  }
  assert.equal(reports[0].device,reports[1].device);
  assert.deepEqual(reports[0].geometry,reports[1].geometry,'Scene geometry accessors and transforms must match');
  console.log(`Verified the exact spec and matching full scene geometry for ${samples.join(' and ')} samples`);
}
if(require.main===module)main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={geometryFingerprint};
