'use strict';

const fs = require('node:fs');
const path = require('node:path');

if (!process.argv[2]) throw new Error('Usage: node deploy/configure-preview.cjs https://<staging-backend>');
const upstream = new URL(process.argv[2]);
if (upstream.protocol !== 'https:' || upstream.username || upstream.password ||
    upstream.pathname !== '/' || upstream.search || upstream.hash) {
  throw new Error('Use the isolated staging backend’s bare HTTPS origin');
}

const routes = ['/api/plans/match', '/api/houses/resolve', '/api/house-assets/:hash/:file'];
const config = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  framework: null,
  buildCommand: 'node deploy/build-vercel.cjs',
  outputDirectory: 'dist',
  headers: ['baked.glb', 'roof.glb'].map(file => ({
    source: '/api/house-assets/:hash/' + file,
    headers: [{ key: 'Content-Type', value: 'model/gltf-binary' }]
  })),
  rewrites: routes.map(source => ({ source, destination: upstream.origin + source }))
};
fs.writeFileSync(path.resolve(__dirname, '..', 'vercel.json'), JSON.stringify(config, null, 2) + '\n');
console.log('Configured same-origin API rewrites to ' + upstream.origin);
