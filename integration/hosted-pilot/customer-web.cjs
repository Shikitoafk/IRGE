'use strict';

const fs = require('node:fs');
const path = require('node:path');

const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.webp':'image/webp', '.mp4':'video/mp4',
  '.woff':'font/woff'
};
const files = ['index.html','app.js','assistant.js','onboarding.js','workspace.js','offer-gallery.js','brief.js',
  'budget.js','budget-ui.js','engineer-pack.js','engine.js','fixtures.js','cinema-demo.js','site-photo.js',
  'tour-route.js','tour.js','panorama-plan.js','panorama-assets.js','panorama-motion.js','panorama-view.js',
  'locale.js','locale-copy.js','locale-patterns.js','international.css','onboarding.css','architecture.css',
  'architecture-motion.js','assets/ui/gsap.min.js','assets/ui/inter.woff','assets/ui/courtyard.webp',
  'assets/ui/courtyard-640.webp','shanyraq-display.woff','irge-render-120-example.webp',
  'irge-demo-118.webp','irge-demo-118.mp4','viewer/site-montage.js'];

function customerWeb(source,baseline) {
  const root = path.join(baseline,'release/site');
  const assets = new Map();
  for (const name of files) {
    const candidate = path.join(source,name);
    const body = fs.readFileSync(fs.existsSync(candidate)?candidate:path.join(root,name));
    const url = name==='index.html'?'/':'/'+name;
    assets.set(url,{body,type:types[path.extname(name)]});
  }
  for (const [url,file] of [['/pilot-client.js',path.join(source,'pilot-client.js')],
    ['/customer-export.js',path.join(__dirname,'customer-export.js')]]) {
    assets.set(url,{body:fs.readFileSync(file),type:types['.js']});
  }
  const index = assets.get('/');
  const blocked = /<script src="(?:catalogue-engine\.js|hybrid-catalogue\.js|match-cache\.js|unique-offer\.js|catalogue-ui\.js)"><\/script>/g;
  const html = index.body.toString('utf8')
    .replace('<html lang="ru">','<html lang="en-US" data-plan-server="enabled" data-asset-variants="enabled" data-hosted-pilot="true">')
    .replace(blocked,'')
    .replace(/<script src="\/?pilot-client\.js"><\/script>/g,'')
    .replace('<script src="app.js"></script>','<script src="/pilot-client.js"></script><script src="app.js"></script>')
    .replace('</body>','<script src="/customer-export.js"></script></body>');
  if (!html.includes('data-hosted-pilot="true"') || !html.includes('src="/pilot-client.js"')) {
    throw Error('Expected the international customer entry');
  }
  index.body = Buffer.from(html);
  return assets;
}

module.exports = { customerWeb };
