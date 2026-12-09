'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');
const { verifySpec, inspectGLB } = require('./contract.cjs');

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
  throw Error('Use: node package-viewer.cjs <html|factory|hosted|hosted-pair> <source path or -> <output file or pair directory>');
}

async function pack(mode,source,output) {
  if(!output) throw Error('An output HTML path is required');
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
    BUNDLE:result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')};
  const template=(await fs.readFile(path.join(__dirname,'template.html'),'utf8')).replaceAll('\r\n','\n');
  const html=template.replace(/__(HOUSE|BASE|ROOF|SKY|ATLAS|BAKED|BUNDLE)__/g,(_,key)=>fragments[key]);
  await fs.mkdir(path.dirname(output),{recursive:true});
  await fs.writeFile(output,html);
  return Buffer.byteLength(html);
}

if(require.main===module) {
  const [mode,source,output]=process.argv.slice(2);
  async function main(){
    if(mode==='hosted-pair'){
      if(source!=='-'||!output) throw Error('Use: node package-viewer.cjs hosted-pair - <output directory>');
      const html=path.join(output,'irge.html');
      const bytes=await pack('hosted',null,html);
      await fs.copyFile(path.join(__dirname,'../irge-host.js'),path.join(output,'irge-host.js'));
      console.log(`${html}: ${bytes} bytes · adapter included`);
      return;
    }
    const bytes=await pack(mode,source,output);
    console.log(`${output}: ${bytes} bytes`);
  }
  main().catch(error=>{console.error(error);process.exitCode=1;});
}

module.exports={pack};
