'use strict';

const { createHash } = require('node:crypto');
const { crossBorder } = require('../../engine.js');
const Budget = require('../../budget.js');
const Plan = require('../../panorama-plan.js');
const { createNavigation } = require('../../viewer/source/navigation.cjs');
const Ajv = require('ajv/dist/2020').default;
const commandSchema = require('./command.schema.json');
const validCommand = new Ajv({strict:true}).compile(commandSchema);

const COMMAND = 'irge.architecture-edit/1';
const REVISION = 'irge.architecture-revision/1';
const GUARD = .15;
const EPS = 1e-6;
const presets = Object.freeze({
  'reference': Object.freeze({ facade: 'mineral', roof: 'flat', treatment: 'none' }),
  'timber-gable': Object.freeze({ facade: 'timber', roof: 'gable', treatment: 'scandinavian' }),
  'mineral-mono': Object.freeze({ facade: 'mineral-stone', roof: 'mono', treatment: 'premium' }),
});
const minima = {
  living: [3.25, 3.05], kitchen: [2.55, 2.45], bed: [2.75, 2.59],
  bath: [1.48, 1.48], utility: [1.57, 1.57],
};
const changeable = new Set(['living', 'kitchen', 'bed']);
const equal = (a, b) => Math.abs(a - b) < EPS;
const digest = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const center = (a, b) => (a + b) / 2;
const round = n => Math.round(n * 1000) / 1000;
function roofDimensions(style, {width,depth}) {
  const eave=.28;
  return { eave, width:width+2*eave, depth:depth+2*eave,
    rise:style==='gable'?Math.min(2.4,width*.26):style==='mono'?Math.min(1.1,width*.15):0 };
}

class EditError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    if (details) this.details = details;
  }
}
function requireEdit(condition, code, message, details) {
  if (!condition) throw new EditError(code, message, details);
}
function fields(object, names) {
  return object && Object.getPrototypeOf(object) === Object.prototype &&
    Object.keys(object).length === names.length && names.every(name => Object.hasOwn(object, name));
}
function index(list, i) {
  requireEdit(Number.isInteger(i) && i >= 0 && i < list.length, 'bad_index', 'Выберите существующую комнату или дверь.');
  return list[i];
}
function measurement(n) {
  requireEdit(typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100,
    'bad_measurement', 'Укажите конечный размер в метрах от 0 до 100.');
  return round(n);
}
function pair(p, a, b) {
  const first = index(p.rooms, a), second = index(p.rooms, b);
  const wall = crossBorder(first, second);
  requireEdit(wall && first !== second && first.t !== 'hall' && second.t !== 'hall',
    'unsupported_wall', 'Выберите две соседние комнаты с общей стеной вне коридора.');
  return [first, second, wall];
}
function openingWall(p, o) {
  if (o.kind === 'entrance') {
    const room = p.rooms[o.rooms[0]];
    return { axis: 'x', fixed: 0, from: room.x, to: room.x + room.w };
  }
  return crossBorder(...o.rooms.map(i => p.rooms[i]));
}
function positionDoor(o, wall, nextCenter, margin = GUARD) {
  requireEdit(wall && wall.axis === o.axis, 'opening_lost', 'Проём потеряет общую стену. Выберите меньший сдвиг.');
  const half = (o.to - o.from) / 2;
  const minCenter = wall.from + margin + half, maxCenter = wall.to - margin - half;
  requireEdit(nextCenter >= minCenter - EPS && nextCenter <= maxCenter + EPS,
    'door_clearance', 'Положение двери не оставляет достаточно стены с обеих сторон.',
    { minCenterM: Math.ceil(minCenter * 1000 - EPS) / 1000, maxCenterM: Math.floor(maxCenter * 1000 + EPS) / 1000 });
  return { ...o, fixed: wall.fixed, from: nextCenter - half, to: nextCenter + half };
}
function checkMinimum(room, previous) {
  const limits = minima[room.t];
  const [minW, minD] = previous?.t === room.t
    ? [Math.min(limits[0], previous.w), Math.min(limits[1], previous.d)] : limits;
  requireEdit(room.w >= minW - EPS && room.d >= minD - EPS, 'room_too_small',
    `Комната «${room.n}» должна быть не меньше ${round(minW)} × ${round(minD)} м.`,
    { room: room.n, minWidthM: round(minW), minDepthM: round(minD) });
}
function resize(p, { roomIndex, neighborIndex, sizeM }) {
  const [a, b, wall] = pair(p, roomIndex, neighborIndex);
  const vertical = wall.axis === 'y', origin = vertical ? 'x' : 'y', size = vertical ? 'w' : 'd';
  const across = vertical ? 'y' : 'x', span = vertical ? 'd' : 'w';
  requireEdit(equal(a[across], b[across]) && equal(a[span], b[span]), 'partial_wall',
    'Редактор поддерживает перенос общей стены, совпадающей по всей длине обеих комнат.');
  const nextSize = measurement(sizeM);
  const [first, second] = a[origin] < b[origin] ? [a, b] : [b, a];
  const end = second[origin] + second[size];
  const split = first === a ? first[origin] + nextSize : end - nextSize;
  const changed = { ...p, rooms: p.rooms.map(r => {
    if (r !== first && r !== second) return r;
    const tmp = r === first ? { ...r, [size]: split - r[origin] } : { ...r, [origin]: split, [size]: end - split };
    checkMinimum(tmp, r);
    return { ...tmp, area: tmp.w * tmp.d };
  }) };
  changed.openings = p.openings.map(o => {
    if (!o.rooms.includes(roomIndex) && !o.rooms.includes(neighborIndex)) return o;
    const oldWall = openingWall(p, o), nextWall = openingWall(changed, o);
    requireEdit(oldWall && nextWall && nextWall.axis === o.axis, 'opening_lost', 'Сдвиг стены оставит дверь без общей стены.');
    if (equal(oldWall.fixed, nextWall.fixed) && equal(oldWall.from, nextWall.from) && equal(oldWall.to, nextWall.to)) return o;
    const doorCenter = center(o.from, o.to);
    const half = (o.to - o.from) / 2;
    const min = nextWall.from + half + GUARD, max = nextWall.to - half - GUARD;
    return positionDoor(o, nextWall, Math.max(min, Math.min(max, doorCenter)));
  });
  return changed;
}
function swap(p, { roomIndex, neighborIndex }) {
  const [a, b] = pair(p, roomIndex, neighborIndex);
  requireEdit(changeable.has(a.t) && changeable.has(b.t), 'unsupported_swap',
    'Можно поменять местами соседние спальни, кухню и гостиную. Санузлы, котельная и коридоры остаются на месте.');
  const rooms = p.rooms.map(r => {
    if (r !== a && r !== b) return r;
    const other = r === a ? b : a;
    const next = { ...r, t: other.t, n: other.n, color: other.color };
    checkMinimum(next, other.t === r.t ? r : undefined);
    return next;
  });
  return { ...p, rooms };
}
const operations = {
  resizePartition: ['roomIndex', 'neighborIndex', 'sizeM'],
  moveDoor: ['openingIndex', 'centerM'],
  swapAdjacentRooms: ['roomIndex', 'neighborIndex'],
  changeExterior: ['preset'],
};
function validateCommand(command) {
  requireEdit(fields(command, ['schema', 'type', 'params']) && command.schema === COMMAND,
    'bad_command', 'Передайте структурированную команду версии irge.architecture-edit/1.');
  requireEdit(typeof command.type === 'string' && Object.hasOwn(operations, command.type), 'unsupported_operation',
    'Эта операция пока не поддерживается.');
  requireEdit(fields(command.params, operations[command.type]), 'bad_parameters', 'Параметры команды неполные или содержат лишние поля.');
  if(command.type==='changeExterior') requireEdit(typeof command.params.preset==='string'&&Object.hasOwn(presets,command.params.preset),
    'unsupported_exterior','Выберите один из поддерживаемых комплектов фасада и крыши.');
  requireEdit(validCommand(command),'bad_parameters','Проверьте номера комнат и дверей, единицы и диапазон размеров.');
}
function auditNavigation(spec) {
  const nav = createNavigation(spec, [], { roomFraming: true, legacyFurniture: false });
  const count = spec.p.rooms.length;
  const poses = Array.from({ length: count + 1 }, (_, i) => nav.pose(i - 1));
  for (let to = 0; to < count; to++) {
    const target = poses[to + 1];
    requireEdit(target && nav.roomAt(target) === to && !nav.blocked(...target), 'blocked_room',
      `В комнате «${spec.p.rooms[to].n}» не осталось безопасной точки обзора.`);
    for (let from = -1; from < count; from++) {
      if (from === to) continue;
      const start = poses[from + 1]?.slice(0, 2);
      const route = start && nav.path(start, to);
      requireEdit(route?.length && route.slice(1).every((next, i) => nav.lineClear(route[i], next)),
        'blocked_route', `После изменения нет свободного прохода в комнату «${spec.p.rooms[to].n}».`,
        { fromRoomIndex: from, roomIndex: to });
    }
  }
  return { roomViewpoints: count, routes: count * count, walkRadiusM: .13 };
}
function result(spec, parent, command, preset, rates, navigation) {
  const appearance = { preset, ...presets[preset] };
  const geometryHash = spec.hash;
  const appearanceKey = digest(['irge.architecture-appearance/1', geometryHash, preset]);
  const id = digest([REVISION, parent, command, geometryHash, appearanceKey, Budget.normalize(rates)]);
  const estimate = Budget.estimate(rates, spec.p);
  const partitionRunM = spec.p.rooms.reduce((sum, a, i, rooms) =>
    sum + rooms.slice(i + 1).reduce((total, b) => {
      const wall = crossBorder(a, b);
      return total + (wall ? wall.to - wall.from : 0);
    }, 0), 0);
  const roof=roofDimensions(appearance.roof,spec.p), slopes=appearance.roof==='gable'?2:1;
  const door=spec.p.openings.find(o=>o.kind==='entrance');
  const glassArea=spec.walls.filter(b=>b.name==='window-glass').reduce((sum,b)=>sum+Math.max(b.w,b.d)*b.h,0);
  const q = { ...estimate.q, partitionRunM: round(partitionRunM),
    roofCoverM2:round(roof.depth*slopes*Math.hypot(roof.width/slopes,roof.rise)),
    netFacadeM2:round(estimate.q.grossFacade-glassArea-(door.to-door.from)*door.height),
    interiorDoorCount: spec.p.openings.filter(o => o.kind === 'interior').length };
  return { schema: REVISION, id, parent, command, geometryVersion: Plan.version, geometryHash, houseSpec: spec, appearance,
    appearanceKey, plan2d: { revisionId: id, geometryHash, plan: spec.p },
    budget: { ...estimate, q, revisionId: id, geometryHash, appearanceKey, facade: appearance.facade, roof: appearance.roof },
    navigation };
}
function createEditor(House) {
  if (House.schema !== 'irge.house-spec/1' || House.geometryVersion !== Plan.version) throw Error('Incompatible HouseSpec builder');
  return {
    original(input, rates = {}) {
      let spec;
      try { spec = House.validate(structuredClone(input)); }
      catch { throw new EditError('invalid_house_spec', 'Откройте исходный проверенный одноэтажный HouseSpec.'); }
      return result(spec, null, null, 'reference', rates, auditNavigation(spec));
    },
    apply(base, command, rates = {}) {
      validateCommand(command);
      const { type, params } = command;
      let preset = base.appearance.preset, p = base.houseSpec.p;
      if (type === 'resizePartition') p = resize(p, params);
      if (type === 'swapAdjacentRooms') p = swap(p, params);
      if (type === 'moveDoor') {
        const door = index(p.openings, params.openingIndex);
        const moved = positionDoor(door, openingWall(p, door), measurement(params.centerM));
        p = { ...p, openings: p.openings.map(o => o === door ? moved : o) };
      }
      if (type === 'changeExterior') {
        preset = params.preset;
      }
      requireEdit(preset !== base.appearance.preset || Plan.canonical(p) !== Plan.canonical(base.houseSpec.p),
        'no_change', 'Команда не меняет проект.');
      let spec;
      try { spec = House.validate(House.fromPlan(p)); }
      catch { throw new EditError('layout_constraints', 'Изменение нарушит правила планировки, зонирования или проходов. Выберите меньший сдвиг или другие комнаты.'); }
      return result(spec, base.id, command, preset, rates, auditNavigation(spec));
    },
  };
}

module.exports = { COMMAND, REVISION, createEditor, EditError, presets, digest, requireEdit, fields, auditNavigation, roofDimensions };
