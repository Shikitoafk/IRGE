'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

function main() {
  const args = process.argv.slice(2);
  const demo = args[0] === '--demo';
  if (demo) args.shift();
  const gpu = demo && args[0] === '--gpu';
  if (gpu) args.shift();
  const [blender = process.env.IRGE_BLENDER, location] = args;
  if (args.length > 2 || (!demo && (!blender || !location))) {
    throw Error('Usage: node start-local.cjs <Blender executable> <project data directory> or node start-local.cjs --demo [Blender executable]');
  }
  const assets = path.join(__dirname, 'textures', 'cc0-sources');
  const executable = blender && path.resolve(blender);
  if (executable && !fs.statSync(executable, { throwIfNoEntry: false })?.isFile()) {
    throw Error('Use the full path to your local Blender executable.');
  }
  if (!demo && !fs.statSync(path.join(assets, 'garden.exr'), { throwIfNoEntry: false })?.isFile()) {
    throw Error('Extract the verified material files before starting IRGE.');
  }
  const model = demo ? 'pilot6' : process.env.IRGE_LEARNED_MODEL || 'pilot6';
  if (!['pilot6', 'pilot5', 'procedural'].includes(model)) {
    throw Error('Expected IRGE_LEARNED_MODEL to be pilot6, pilot5 or procedural.');
  }
  const port = Number(process.env.PORT || (demo ? 18790 : 18789));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Choose a valid local PORT.');
  const data = demo ? fs.mkdtempSync(path.join(os.tmpdir(), 'irge-demo-')) : path.resolve(location);
  if (demo) fs.cpSync(path.join(__dirname, 'competition-demo'), data, { recursive: true, force: false });
  const env = {
    ...process.env,
    HOST: '127.0.0.1', PORT: String(port), IRGE_AUTO_GENERATE_OFFERS: '1',
    IRGE_LEARNED: model === 'procedural' ? '0' : '1',
    IRGE_LEARNED_MODEL: model === 'procedural' ? 'pilot6' : model,
    IRGE_DEMO_OFFER: demo ? '1' : '0',
    IRGE_MONTAGE_DEVICE: gpu ? 'GPU' : 'CPU',
    IRGE_DATA_DIR: path.join(data, 'offers'),
    IRGE_FACTORY_DIR: path.join(data, 'factory'),
    IRGE_PREVIEW_DIR: path.join(data, 'previews'),
    IRGE_FACTORY_ROOT: path.join(__dirname, 'exporter'),
    IRGE_RENDER_ASSETS: assets,
    IRGE_BLENDER: executable || ''
  };
  fs.mkdirSync(env.IRGE_PREVIEW_DIR, { recursive: true });
  const prepared = path.join(__dirname, 'prepared-previews');
  for (const house of fs.readdirSync(prepared, { withFileTypes: true })) {
    if (!house.isDirectory()) continue;
    const from = path.join(prepared, house.name);
    for (const version of fs.readdirSync(from, { withFileTypes: true })) {
      if (!version.isDirectory()) continue;
      const to = path.join(env.IRGE_PREVIEW_DIR, house.name, version.name);
      if (!fs.existsSync(to)) fs.cpSync(path.join(from, version.name), to, { recursive: true, force: false, errorOnExist: true });
    }
  }
  const commands = [['server.cjs']];
  if (!demo) commands.push(['generation-worker.cjs'], ['integration/capture-house-previews.cjs', '--watch',
    path.join(__dirname, 'release', 'site'), env.IRGE_PREVIEW_DIR, env.IRGE_FACTORY_DIR]);
  const children = commands.map(([file, ...params]) => spawn(process.execPath, [path.join(__dirname, file), ...params],
    { stdio: file === 'server.cjs' ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit', env, windowsHide: true }));
  let stopping = false;
  function stop(code) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) {
      if (child.exitCode !== null) continue;
      if (child.connected) child.disconnect();
      else child.kill();
    }
  }
  for (const child of children) {
    child.on('error', error => { console.error(error.message); stop(1); });
    child.on('exit', code => stop(code ?? 1));
  }
  process.once('SIGINT', () => stop(0));
  process.once('SIGTERM', () => stop(0));
  const url = 'http://127.0.0.1:' + port + '/';
  console.log('IRGE · ' + url);
  if (demo) console.log('Competition rehearsal · ' + url + '?competition=rehearsal');
  console.log('Local data · ' + data);
}

try { main(); } catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
