'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');

const [blender,assets,data]=process.argv.slice(2);
if(!blender||!assets||!data) {
  console.error('Usage: node start-local.cjs <Blender executable> <CC0 assets directory> <local data directory>');
  process.exitCode=1;
} else {
  const location=path.resolve(data);
  const env={...process.env,HOST:'127.0.0.1',IRGE_AUTO_GENERATE_OFFERS:'1',
    IRGE_DATA_DIR:path.join(location,'offers'),IRGE_FACTORY_DIR:path.join(location,'factory'),
    IRGE_FACTORY_ROOT:path.join(__dirname,'exporter'),IRGE_BLENDER:path.resolve(blender),
    IRGE_RENDER_ASSETS:path.resolve(assets)};
  if(!fs.statSync(env.IRGE_BLENDER,{throwIfNoEntry:false})?.isFile()||
     !fs.statSync(path.join(env.IRGE_RENDER_ASSETS,'garden.exr'),{throwIfNoEntry:false})?.isFile()) {
    console.error('Use the installed Blender executable and the verified Graphics Lab CC0 assets directory.');
    process.exitCode=1;
  } else {
    const children=[ 'server.cjs','generation-worker.cjs' ].map(file=>
      spawn(process.execPath,[path.join(__dirname,file)],{stdio:'inherit',env,windowsHide:true}));
    let stopping=false;
    function stop(code) {
      if(stopping)return;
      stopping=true;
      process.exitCode=code;
      for(const child of children) if(child.exitCode===null) child.kill();
    }
    for(const child of children) {
      child.on('error',error=>{console.error(error.message);stop(1);});
      child.on('exit',()=>stop(1));
    }
    process.once('SIGINT',()=>stop(0));
    process.once('SIGTERM',()=>stop(0));
  }
}
