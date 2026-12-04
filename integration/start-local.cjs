'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');

const [blender,second,third]=process.argv.slice(2);
const data=third??second;
const assets=third?second:path.join(__dirname,'textures','cc0-sources');
if(!blender||!assets||!data) {
  console.error('Usage: node start-local.cjs <Blender executable> [CC0 assets directory] <local data directory>');
  process.exitCode=1;
} else {
  const location=path.resolve(data);
  const env={...process.env,HOST:'127.0.0.1',IRGE_AUTO_GENERATE_OFFERS:'1',
    IRGE_DATA_DIR:path.join(location,'offers'),IRGE_FACTORY_DIR:path.join(location,'factory'),
    IRGE_PREVIEW_DIR:process.env.IRGE_PREVIEW_DIR?path.resolve(process.env.IRGE_PREVIEW_DIR):path.join(location,'previews'),
    IRGE_FACTORY_ROOT:path.join(__dirname,'exporter'),IRGE_BLENDER:path.resolve(blender),
    IRGE_RENDER_ASSETS:path.resolve(assets)};
  if(!fs.statSync(env.IRGE_BLENDER,{throwIfNoEntry:false})?.isFile()||
     !fs.statSync(path.join(env.IRGE_RENDER_ASSETS,'garden.exr'),{throwIfNoEntry:false})?.isFile()) {
    console.error('Use the installed Blender executable and the verified Graphics Lab CC0 assets directory.');
    process.exitCode=1;
  } else {
    fs.mkdirSync(env.IRGE_PREVIEW_DIR,{recursive:true});
    const prepared=path.join(__dirname,'prepared-previews');
    for(const house of fs.readdirSync(prepared,{withFileTypes:true})){
      if(!house.isDirectory())continue;
      for(const version of fs.readdirSync(path.join(prepared,house.name),{withFileTypes:true})){
        if(!version.isDirectory())continue;
        const source=path.join(prepared,house.name,version.name),target=path.join(env.IRGE_PREVIEW_DIR,house.name,version.name);
        if(!fs.existsSync(target))fs.cpSync(source,target,{recursive:true,force:false,errorOnExist:true});
      }
    }
    const commands=[['server.cjs'],['generation-worker.cjs'],['integration/capture-house-previews.cjs','--watch',
      path.join(__dirname,'release','site'),env.IRGE_PREVIEW_DIR,env.IRGE_FACTORY_DIR]];
    const children=commands.map(([file,...args])=>spawn(process.execPath,[path.join(__dirname,file),...args],{stdio:'inherit',env,windowsHide:true}));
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
