'use strict';

const { render } = require('../../viewer/source/package-viewer.cjs');
const { digest, presets, roofDimensions } = require('./edit.cjs');

const FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
const CORNERS = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const CONTOUR = {
  'reference': { wall: '#e1d6bb', roof: '#4c5144' },
  'timber-gable': { wall: '#ac7850', roof: '#393c43' },
  'mineral-mono': { wall: '#d5cdc1', plinth:'#8c8276', roof: '#4c4e54' },
};
const frame = '#4a4540';
const ceil = '#f0e8d9';
const linear = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
const rgba = hex => [1, 3, 5].map(i => linear(parseInt(hex.slice(i, i + 2), 16) / 255)).concat(1);
const padding = (length, fill = 0) => Buffer.alloc((4 - length % 4) % 4, fill);

function block(box, color = box.color) {
  return { color, corners: CORNERS.map(([x, y, z]) => [box.x + x * box.w, box.y + y * box.d, box.z + z * box.h]) };
}
function sloped(x0, x1, y0, y1, z0, z1, color, base = null) {
  return { color, corners: CORNERS.map(([x, y, z]) => [
    x ? x1 : x0, y ? y1 : y0, z ? (x ? z1 : z0) + .18 : base ?? (x ? z1 : z0),
  ]) };
}
function normalizedCross([a, b, c], [d, e, f], [g, h, i]) {
  const x = [d-a, e-b, f-c], y = [g-a, h-b, i-c];
  const n = [x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]];
  const length = Math.hypot(...n);
  return n.map(component => component / length);
}
function shell(spec, preset) {
  const palette = CONTOUR[preset];
  const {width:w,depth:d,height:h} = spec.p;
  const boxes = spec.walls.filter(b => b.name !== 'window-glass');
  const main = boxes.flatMap(b=>{
    const isExterior=/^(outer-|front-wall|back-wall|entry-lintel|window-sill|window-header|lintel)/.test(b.name) &&
      (b.x<0||b.y<0||b.x+b.w>w||b.y+b.d>d);
    if(!isExterior) return [block(b)];
    if(!palette.plinth||b.z>=.42) return [block(b,palette.wall)];
    const band=Math.min(.42-b.z,b.h);
    return [block({...b,h:band},palette.plinth),
      ...(b.h>band+1e-6?[block({...b,z:b.z+band,h:b.h-band},palette.wall)]:[])];
  });
  main.push(...spec.fixtures.map(b => block(b)));
  for (const door of spec.p.openings) {
    const depth = .12, jamb = .035;
    for (const start of [door.from - jamb, door.to]) {
      main.push(block(door.axis === 'x'
        ? {x:start,y:door.fixed-depth/2,z:0,w:jamb,d:depth,h:door.height}
        : {x:door.fixed-depth/2,y:start,z:0,w:depth,d:jamb,h:door.height}, frame));
    }
  }
  // Canonical roof stays a HouseSpec concept slab. The revision’s style supplies its renderable cover.
  const roofForm = presets[preset].roof;
  const {eave,rise}=roofDimensions(roofForm,spec.p);
  const [x0,x1,y0,y1] = [-eave,w+eave,-eave,d+eave];
  const cover = [block({x:.073,y:.073,z:h-.03,w:w-.146,d:d-.146,h:.05},ceil)];
  if (roofForm === 'flat') cover.push(...spec.roof.map(b => block(b, palette.roof)));
  if (roofForm === 'gable') {
    const ridge = w/2;
    const edge=h+rise*eave/(ridge+eave)-.17, peak=h+rise-.17;
    cover.push(sloped(0,ridge,0,d,edge,peak,palette.wall,h),
      sloped(ridge,w,0,d,peak,edge,palette.wall,h));
    cover.push(sloped(x0,ridge,y0,y1,h,h+rise,palette.roof), sloped(ridge,x1,y0,y1,h+rise,h,palette.roof));
  }
  if (roofForm === 'mono') {
    const inset=rise*eave/(w+2*eave);
    cover.push(sloped(0,w,0,d,h+inset-.17,h+rise-inset-.17,palette.wall,h));
    cover.push(sloped(x0,x1,y0,y1,h,h+rise,palette.roof));
  }
  return { main, cover };
}
function glb(solid, role, revision) {
  const geometry = new Map();
  for (const {color, corners} of solid) {
    if (!geometry.has(color)) geometry.set(color, {position:[], normal:[]});
    const {position, normal} = geometry.get(color);
    for (const face of FACES) {
      const points = face.map(index => {
        const [x,y,z] = corners[index];
        return [x,z,-y];
      });
      const n = normalizedCross(...points);
      for (const i of [0,1,2,0,2,3]) {
        position.push(...points[i]);
        normal.push(...n);
      }
    }
  }
  const parts = [], views = [], accessors = [];
  let offset = 0;
  function attribute(numbers) {
    const bytes = Buffer.alloc(numbers.length*4);
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    numbers.forEach((component,i) => {
      bytes.writeFloatLE(component,i*4);
      const v = bytes.readFloatLE(i*4), axis = i % 3;
      min[axis] = Math.min(v,min[axis]); max[axis] = Math.max(v,max[axis]);
    });
    const bufferView = views.push({buffer:0,byteOffset:offset,byteLength:bytes.length,target:34962}) - 1;
    offset += bytes.length; parts.push(bytes);
    return accessors.push({bufferView,componentType:5126,count:numbers.length/3,type:'VEC3',min,max}) - 1;
  }
  const materials = [];
  const primitives = Array.from(geometry, ([color, data]) => ({
    attributes: { POSITION: attribute(data.position), NORMAL: attribute(data.normal) },
    material: materials.push({pbrMetallicRoughness:{baseColorFactor:rgba(color),metallicFactor:0,roughnessFactor:.86}}) - 1,
  }));
  const meta = { schema:'irge.architecture-preview/1',geometryHash:revision.geometryHash,appearanceKey:revision.appearanceKey,role };
  const json = Buffer.from(JSON.stringify({
    asset:{version:'2.0',generator:'IRGE Architecture Engine',extras:meta},scene:0,scenes:[{nodes:[0]}],
    nodes:[{mesh:0,extras:{irgeSurface:'gltf'}}],meshes:[{primitives}],materials,accessors,bufferViews:views,
    buffers:[{byteLength:offset}],
  }));
  const pad = padding(json.length, 32), jsonHeader = Buffer.alloc(8), binHeader = Buffer.alloc(8), header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + pad.length + offset, 8);
  jsonHeader.writeUInt32LE(json.length+pad.length); jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  binHeader.writeUInt32LE(offset); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header,jsonHeader,json,pad,binHeader,...parts]);
}
function preparePreview(revision) {
  const { main, cover } = shell(revision.houseSpec,revision.appearance.preset);
  const model = glb(main,'model',revision), roof = glb(cover,'roof',revision);
  const files = { model:{sha256:digest(model),byteLength:model.length}, roof:{sha256:digest(roof),byteLength:roof.length} };
  return { model, roof, descriptor: {
    schema:'irge.architecture-preview/1',profile:'concept',revisionId:revision.id,geometryHash:revision.geometryHash,
    appearanceKey:revision.appearanceKey,assetVersion:digest(['irge.architecture-preview/1',revision.appearanceKey,files.model.sha256,files.roof.sha256]),files,
  } };
}
async function renderPreview(edition, payload) {
  return render('concept', {
    house:edition.houseSpec, model:payload.model, roof:payload.roof, identity:payload.descriptor,
  });
}
module.exports = { preparePreview, renderPreview };
