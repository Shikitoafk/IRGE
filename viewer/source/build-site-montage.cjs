'use strict';
const path=require('node:path');
const esbuild=require('esbuild');

const outfile=process.argv[2]??path.join(__dirname,'../site-montage.js');
esbuild.build({
  entryPoints:[path.join(__dirname,'site-montage.js')],bundle:true,format:'iife',globalName:'IRGESiteMontage',
  legalComments:'inline',platform:'browser',external:['node:crypto'],minify:true,outfile,
}).catch(error=>{console.error(error.message);process.exitCode=1;});
