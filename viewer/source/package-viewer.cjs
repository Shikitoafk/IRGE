'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');
const { verifySpec, inspectGLB, verifyConcept } = require('./contract.cjs');

const uri = (mime,bytes) => `data:${mime};base64,${bytes.toString('base64')}`;

function extract(html,id) {
  const marker=`id="${id}">`;
  const start=html.indexOf(marker);
  if(start<0) throw Error(`Missing ${id}`);
  const at=start+marker.length;
  const end=html.indexOf('</script>',at);
  if(end<0) throw Error(`Unclosed ${id}`);
  return html.slice(at,end).trim();
}

async function inputs(mode,source) {
  if(mode==='concept') {
    const {house,model,roof,identity}=source;
    const exact = bytes=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    await verifyConcept(identity,house,exact(model),exact(roof));
    return {house:JSON.stringify(house),base:uri('model/gltf-binary',model),roof:uri('model/gltf-binary',roof),
      sky:'',atlas:'',identity:JSON.stringify(identity)};
  }
  if(mode==='hosted') return {house:'',base:'',roof:'',sky:'',atlas:''};
  if(mode==='html') {
    const html=await fs.readFile(source,'utf8');
    return {house:extract(html,'house-data'),base:extract(html,'asset-base'),roof:extract(html,'asset-roof'),
      sky:extract(html,'asset-sky'),atlas:extract(html,'asset-atlas')};
  }
  if(mode==='factory') {
    const read=file=>fs.readFile(path.join(source,file));
    const [house,base,roof,atlas]=await Promise.all(['house-spec.json','baked.glb','roof.glb','illumination.png'].map(read));
    const sky=await read('sky.jpg').catch(error=>{if(error.code!=='ENOENT') throw error;});
    return {house:house.toString('utf8'),base:uri('model/gltf-binary',base),roof:uri('model/gltf-binary',roof),
      sky:sky?uri('image/jpeg',sky):'',atlas:uri('image/png',atlas)};
  }
  throw Error('Use: node package-viewer.cjs <html|factory|hosted> <source path or -> <output.html>');
}

async function render(mode,source) {
  const assets=await inputs(mode,source);
  if(assets.house) {
    const spec=JSON.parse(assets.house);
    await verifySpec(spec,spec.hash,{legacy:mode==='html'});
    for(const role of ['base','roof']) {
      const bytes=Buffer.from(assets[role].split(',')[1],'base64');
      inspectGLB(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    }
  }
  const result=await esbuild.build({entryPoints:[path.join(__dirname,'viewer.js')],bundle:true,
    nodePaths:process.env.NODE_PATH?.split(path.delimiter)||[],format:'iife',legalComments:'inline',platform:'browser',external:['node:crypto'],minify:true,write:false});
  const fragments={HOUSE:assets.house.replaceAll('<','\\u003c'),BASE:assets.base,ROOF:assets.roof,
    SKY:assets.sky,ATLAS:assets.atlas,BAKED:assets.atlas?'data-baked="true"':'',
    CONCEPT:assets.identity?.replaceAll('<','\\u003c')??'',
    BUNDLE:result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')};
  const template=(await fs.readFile(path.join(__dirname,'template.html'),'utf8')).replaceAll('\r\n','\n');
  return template.replace(/__(HOUSE|BASE|ROOF|SKY|ATLAS|BAKED|CONCEPT|BUNDLE)__/g,(_,key)=>fragments[key]);
}

async function pack(mode,source,output) {
  if(!output) throw Error('An output HTML path is required');
  const html=await render(mode,source);
  await fs.mkdir(path.dirname(output),{recursive:true});
  await fs.writeFile(output,html);
  return Buffer.byteLength(html);
}

if(require.main===module) {
  const [mode,source,output]=process.argv.slice(2);
  pack(mode,source,output).then(bytes=>console.log(`${output}: ${bytes} bytes`))
    .catch(error=>{console.error(error);process.exitCode=1;});
}

module.exports={pack,render};
