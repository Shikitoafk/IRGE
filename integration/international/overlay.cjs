'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [inputArg, outputArg] = process.argv.slice(2);
assert(inputArg && outputArg, 'Usage: node overlay.cjs <extracted competition release> <new candidate directory>');
const input = fs.realpathSync(inputArg);
const output = path.resolve(outputArg);
const baseline = '7e4a9d374b0b7e4f5e782c0c6d645a4377bb9579';
const release = JSON.parse(fs.readFileSync(path.join(input, 'RELEASE.json'), 'utf8'));
assert.equal(release.source, baseline);
assert(!fs.existsSync(output), 'Choose a new candidate directory');
const realParent = fs.realpathSync(path.dirname(output));
const destination = path.join(realParent, path.basename(output));
const within = path.relative(input, destination);
assert(within.startsWith('..'+path.sep) || path.isAbsolute(within), 'Candidate must be outside the approved release');

fs.cpSync(input, output, { recursive: true, errorOnExist: true, force: false });
const root = path.resolve(__dirname, '../..');
const site = path.join(output, 'release', 'site');
const customer = ['app.js','assistant.js','brief.js','budget-ui.js','budget.js','engineer-pack.js','international.css',
  'locale.js','locale-copy.js','locale-patterns.js','offer-gallery.js','onboarding.js','site-photo.js','workspace.js'];
for (const file of customer) fs.copyFileSync(path.join(root, file), path.join(site, file));
fs.copyFileSync(path.join(root,'integration/premium-async/browser.js'),path.join(site,'premium-generation.js'));
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const exclude = new Set(['catalogue-engine.js','hybrid-catalogue.js','match-cache.js','unique-offer.js','catalogue-ui.js']);
html = html.replace('<html lang="ru">','<html lang="ru" data-plan-server="enabled" data-asset-variants="enabled">')
  .replace(/<script src="([^"]+)"><\/script>/g, (tag, file) => exclude.has(file) ? '' : tag)
  .replace('<script src="assistant.js"></script>','<script src="competition-offer.js"></script><script src="premium-generation.js"></script><script src="assistant.js"></script>')
  .replace('<script src="site-photo.js"></script>','<script src="site-montage-hq.js"></script><script src="site-photo-hq.js"></script><script src="site-photo.js"></script>');
fs.writeFileSync(path.join(site,'index.html'),html);
fs.renameSync(path.join(output,'SHA256SUMS'),path.join(output,'SHA256SUMS.competition-baseline'));
fs.writeFileSync(path.join(output,'INTERNATIONAL.json'), JSON.stringify({baseline, scope:'frontend overlay', modified:[...customer,'index.html','premium-generation.js']},null,2)+'\n');
console.log(output);
