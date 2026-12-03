'use strict';

const fs = require('node:fs');
const path = require('node:path');

const frontendRoot = path.resolve(__dirname, '..');
const rootExtensions = new Set(['.html', '.js', '.css', '.webp', '.mp4', '.woff']);
const siteFiles = fs.readdirSync(frontendRoot, { withFileTypes: true })
  .filter(file => file.isFile() && rootExtensions.has(path.extname(file.name)) &&
    (path.extname(file.name) !== '.html' || file.name === 'index.html'))
  .map(file => file.name);
siteFiles.push('typography-license.txt');
for (const directory of ['panoramas', 'viewer']) {
  for (const file of fs.readdirSync(path.join(frontendRoot, directory), { withFileTypes: true })) {
    if (file.isFile()) siteFiles.push(directory + '/' + file.name);
  }
}

function prepare(destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const file of siteFiles) {
    const target = path.join(destination, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (file !== 'index.html') {
      fs.copyFileSync(path.join(frontendRoot, file), target);
      continue;
    }
    const html = fs.readFileSync(path.join(frontendRoot, file), 'utf8');
    const marker = '<html lang="ru">';
    const welcome = '<div class="welcome-shell">';
    if (!html.includes(marker) || !html.includes(welcome)) {
      throw new Error('Could not configure the staging frontend');
    }
    const notice = '<p role="note" data-irge-staging style="margin:0;padding:.4rem 1rem;text-align:center;' +
      'font-size:.875rem;background:#f2ead8;color:#252a27">' +
      'Тестовый стенд. Готовые 3D-модели доступны. Новые модели готовятся вручную.</p>';
    fs.writeFileSync(target, html.replace(marker, '<html lang="ru" data-plan-server="enabled">')
      .replace(welcome, welcome + notice));
  }
  return destination;
}

if (require.main === module) {
  const destination = path.resolve(process.argv[2] ?? 'dist');
  console.log('Staging frontend built at ' + prepare(destination));
}

module.exports = { prepare, siteFiles };
