'use strict';
// Fetches the CC0 Poly Haven sources used by export_pbr.py into ./downloads and writes downloads/LICENSES.json.
// All assets are CC0 (https://polyhaven.com/license). Every file is checked against the API's MD5.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(process.env.IRGE_RENDER_ASSETS || path.join(__dirname, 'downloads'));
const agent = 'IRGE-3D/1.0 (architectural walkthrough)';
// [id, resolution]. Models keep their own PBR textures.
const models = [
  ['modern_coffee_table_01', '1k'], ['modern_arm_chair_01', '1k'], ['modern_wooden_cabinet', '1k'],
  ['potted_plant_02', '1k'], ['potted_plant_01', '1k'], ['potted_plant_04', '1k'],
  ['modern_ceiling_lamp_01', '1k'], ['wooden_table_02', '1k'], ['dining_chair_02', '1k'],
  ['side_table_01', '1k'], ['hanging_picture_frame_02', '1k'], ['book_encyclopedia_set_01', '1k'],
  ['ceramic_vase_01', '1k'], ['wooden_bowl_01', '1k'], ['shrub_04', '1k'], ['tree_small_02', '1k'],
  ['shrub_02', '1k'], ['shrub_03', '1k'], ['throw_pillows_01', '1k'], ['outdoor_table_chair_set_01', '1k'],
];
// [id, resolution, maps]. Surfaces are tiled by export_pbr.py at their real-world size.
const surfaces = [
  ['wood_floor', '2k'], ['white_plaster_02', '1k'], ['plastered_wall_02', '1k'], ['concrete_wall_008', '1k'],
  ['box_profile_metal_sheet', '1k'], ['long_white_tiles', '1k'], ['large_grey_tiles', '1k'], ['marble_01', '1k'],
  ['kitchen_wood', '1k'], ['fine_grained_wood', '1k'], ['rough_linen', '1k'], ['wool_boucle', '1k'],
  ['waffle_pique_cotton', '1k'], ['poly_wool_herringbone', '1k'], ['leafy_grass', '2k'], ['square_concrete_pavers', '1k'],
  ['gravel', '1k'], ['oak_veneer_01', '1k'], ['wood_chips', '1k'], ['wood_planks_grey', '1k'],
];
const maps = { diff: 'Diffuse', nor: 'nor_gl', rough: 'Rough' };

async function fetchChecked(url, host) {
  if (new URL(url).origin !== `https://${host}`) throw Error(`Unexpected asset URL ${url}`);
  const response = await fetch(url, { headers: { 'User-Agent': agent }, redirect: 'error', signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw Error(`${response.status} ${url}`);
  return response;
}

async function get(file, relative) {
  const destination = path.resolve(root, relative);
  if (!destination.startsWith(root + path.sep)) throw Error(`Unexpected asset path ${relative}`);
  const md5 = bytes => crypto.createHash('md5').update(bytes).digest('hex');
  const old = await fs.readFile(destination).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (old && md5(old) === file.md5) return;
  const data = Buffer.from(await (await fetchChecked(file.url, 'dl.polyhaven.org')).arrayBuffer());
  if (md5(data) !== file.md5) throw Error(`Checksum mismatch: ${relative}`);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, data);
}

const api = async route => (await fetchChecked(`https://api.polyhaven.com/${route}`, 'api.polyhaven.com')).json();

async function model(id, res) {
  const file = (await api(`files/${id}`)).gltf[res].gltf;
  await Promise.all([get(file, `${id}/${id}_${res}.gltf`),
    ...Object.entries(file.include).map(([name, asset]) => get(asset, `${id}/${name}`))]);
}

async function surface(id, res) {
  const listing = await api(`files/${id}`);
  for (const [short, key] of Object.entries(maps)) {
    const entry = listing[key]?.[res]?.jpg;
    if (!entry) { if (short === 'diff') throw Error(`No diffuse map for ${id}`); continue; }
    await get(entry, `surfaces/${id}_${short}.jpg`);
  }
}

(async () => {
  const licenses = [];
  const record = async (id, type) => {
    const info = await api(`info/${id}`);
    licenses.push({ id, type, name: info.name, authors: Object.keys(info.authors || {}), license: 'CC0-1.0',
      source: `https://polyhaven.com/a/${id}`, dimensionsMm: info.dimensions ?? null });
  };
  for (const [id, res] of models) { await model(id, res); await record(id, 'model'); console.log('model', id); }
  for (const [id, res] of surfaces) { await surface(id, res); await record(id, 'texture'); console.log('surface', id); }
  const hdri = await api('files/dry_orchard_meadow');
  await get(hdri.hdri['2k'].exr, 'garden.exr');
  await record('dry_orchard_meadow', 'hdri');
  await fs.writeFile(path.join(root, 'LICENSES.json'), JSON.stringify(licenses, null, 2));
  console.log(`${licenses.length} CC0 sources in ${root}`);
})().catch(error => { console.error(error); process.exitCode = 1; });
