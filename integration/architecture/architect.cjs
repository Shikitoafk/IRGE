'use strict';

const { COMMAND, EditError, requireEdit, digest } = require('./edit.cjs');

const HASH = /^[0-9a-f]{64}$/;
const normalize = value=>value.normalize('NFC').toLowerCase().replaceAll('ё','е').replace(/\s+/gu,' ').trim();
const metric = '(\\d+(?:[,.]\\d+)?)\\s*(?:m|м)';
const examples = [
  'Передвинь дверь №1 на отметку 4,566 м',
  'Измени размер комнаты «Гостевой санузел» рядом с «Кухня» до 2,154 м',
  'Поменяй местами «Спальня 2» и «Спальня 3»',
  'Выбери деревянный фасад и двускатную крышу',
];
const exterior = new Map([
  ['деревянный фасад и двускатную крышу','timber-gable'],
  ['timber facade and gable roof','timber-gable'],
  ['минеральный фасад с камнем и односкатную крышу','mineral-mono'],
  ['mineral stone facade and mono-pitch roof','mineral-mono'],
  ['минеральную штукатурку и плоскую крышу','reference'],
  ['mineral plaster and flat roof','reference'],
]);
const amount = text=>Number(text.replace(',','.'));
const command = (type,params)=>({schema:COMMAND,type,params});

function roomIndex(rooms, query) {
  const key=normalize(query);
  const number=/^(?:#|№)\s*(\d+)$/.exec(key);
  const matches=rooms.filter(room=>number?room.index===Number(number[1])-1:
    normalize(room.name)===key||normalize(room.name).startsWith(key+' '));
  if(matches.length!==1) throw new EditError('ambiguous_request',matches.length?
    'Указано несколько комнат. Выберите точное название или номер.':
    'Комната не найдена. Используйте её название или номер из активного плана.',
    {matches:matches.map(room=>room.name)});
  return matches[0].index;
}

// Providers return an untrusted command only. They receive no HouseSpec or ability to write revisions.
const deterministicProvider = Object.freeze({
  interpret(text,{rooms,openings}) {
    const input=normalize(text).replace(/[.!?]$/u,'').replace(/[“”«»]/gu,'"');
    if(/(?:^|[ ,])(?:не\s+(?:меняй|передвигай|двигай|трогай|ставь|выбирай|перемещай|сдвигай|делай|увеличивай|уменьшай|переноси)|do not|don't|keep unchanged)(?:[ ,]|$)/u.test(input)) {
      throw new EditError('contradictory_request','Запрос содержит запрет на изменение. Сформулируйте одну согласованную правку.');
    }
    if(/;|\b(?:then|also)\b|(?:^|\s)(?:затем|потом|также|одновременно)(?:\s|$)/u.test(input)) {
      throw new EditError('multiple_operations','Рассматривайте по одной правке за раз.');
    }
    let m;
    if((m=new RegExp('^(?:передвинь дверь|перемести дверь|сдвинь дверь|move door)\\s*(?:№|#)?\\s*(\\d+) (?:на отметку|to) '+metric+'$','u').exec(input))) {
      return command('moveDoor',{openingIndex:Number(m[1])-1,centerM:amount(m[2])});
    }
    if((m=new RegExp('^(?:передвинь входную дверь|move (?:the )?entrance door) (?:на отметку|to) '+metric+'$','u').exec(input))) {
      const entrances=openings.filter(item=>item.kind==='entrance');
      requireEdit(entrances.length===1,'ambiguous_request','Укажите точный номер входной двери.');
      return command('moveDoor',{openingIndex:entrances[0].index,centerM:amount(m[1])});
    }
    if((m=new RegExp('^(?:измени размер комнаты|resize room) "([^"]+)" (?:рядом с|next to) "([^"]+)" (?:до|to) '+metric+'$','u').exec(input))) {
      return command('resizePartition',{roomIndex:roomIndex(rooms,m[1]),neighborIndex:roomIndex(rooms,m[2]),sizeM:amount(m[3])});
    }
    if((m=/^(?:поменяй местами|swap) "([^"]+)" (?:и|and) "([^"]+)"$/u.exec(input))) {
      return command('swapAdjacentRooms',{roomIndex:roomIndex(rooms,m[1]),neighborIndex:roomIndex(rooms,m[2])});
    }
    if((m=/^(?:выбери|use) (.+)$/u.exec(input))&&exterior.has(m[1])) {
      return command('changeExterior',{preset:exterior.get(m[1])});
    }
    if(/(?:фасад|крыш|facade|roof)/u.test(input)&&
        [...input.matchAll(/двускатн|односкатн|плоск\p{L}* крыш|gable roof|mono-pitch roof|flat roof/gu)].length>1) {
      throw new EditError('contradictory_request','Для одной версии выберите один тип крыши и совместимый фасад.');
    }
    if(/^(?:передвинь (?:входную )?дверь|перемести дверь|сдвинь дверь|move (?:door|(?:the )?entrance door)|измени размер комнаты|resize room|поменяй местами|swap)(?:\s|$)/u.test(input)) {
      throw new EditError('ambiguous_request','Уточните дверь, комнаты или размер по образцу команды.',{examples});
    }
    throw new EditError('unsupported_request','Поддерживаются сдвиг двери, размер комнаты, обмен соседних комнат и готовые пары фасада и крыши.',{examples});
  }
});

function context(revision) {
  return {
    rooms:revision.houseSpec.p.rooms.map((room,index)=>({index,name:room.n,type:room.t})),
    openings:revision.houseSpec.p.openings.map((opening,index)=>({index,kind:opening.kind,rooms:[...opening.rooms]})),
  };
}
function summarize(before,after) {
  const {p:old}=before.houseSpec,{p:plan}=after.houseSpec;
  const rooms=plan.rooms.flatMap((room,i)=>JSON.stringify(room)===JSON.stringify(old.rooms[i])?[]:
    [{index:i,before:old.rooms[i],after:room}]);
  const openings=plan.openings.flatMap((opening,i)=>JSON.stringify(opening)===JSON.stringify(old.openings[i])?[]:
    [{index:i,before:old.openings[i],after:opening}]);
  return {rooms,openings,appearance:{before:before.appearance,after:after.appearance},
    budget:{before:before.budget,after:after.budget}};
}
function createArchitect(store, provider=deterministicProvider) {
  return {
    examples,
    async propose(project,baseRevision,text) {
      requireEdit(typeof text==='string'&&text.trim()&&text.length<=400,'invalid_request','Опишите одну правку длиной до 400 символов.');
      const before=store.current(project,baseRevision);
      const candidate=await provider.interpret(text,context(before));
      const {id,revision}=store.propose(project,baseRevision,candidate);
      return {schema:'irge.architecture-proposal/1',id,baseRevision,command:revision.command,
        proposedRevision:revision.id,geometryHash:revision.geometryHash,appearanceKey:revision.appearanceKey,
        plan2d:revision.plan2d,changes:summarize(before,revision)};
    },
  };
}

function factoryRequest(revision, exporterRevision) {
  requireEdit(typeof exporterRevision==='string'&&/^[0-9a-f]{40}$/.test(exporterRevision),
    'invalid_exporter','Укажите точный 40-значный коммит экспортёра.');
  const schema='irge.architecture-factory-request/1';
  const {geometryVersion,geometryHash,appearanceKey,houseSpec,appearance,id:revisionId}=revision;
  const houseSpecSha256=digest(houseSpec);
  const settings={profile:'customer-pbr-v1',textureProfile:'full',atlas:2048,samples:256,treatment:appearance.treatment};
  const key=digest([schema,geometryVersion,geometryHash,appearanceKey,houseSpecSha256,exporterRevision,settings]);
  return {schema,key,revisionId,geometryVersion,geometryHash,appearanceKey,houseSpecSha256,exporterRevision,settings,houseSpec};
}

function originFor(spec,generation=null) {
  if(generation!==null) requireEdit(generation&&Object.getPrototypeOf(generation)===Object.prototype&&
    generation.geometryHash===spec.hash&&['learned','procedural'].includes(generation.kind)&&
    (generation.kind!=='learned'||typeof generation.checkpointSha256==='string'&&HASH.test(generation.checkpointSha256)&&
      Number.isSafeInteger(generation.seed)&&Number.isSafeInteger(generation.trial)),
  'invalid_provenance','Данные генерации должны соответствовать исходному HouseSpec.');
  return {geometryHash:spec.hash,houseSpecSha256:digest(spec),generation};
}

module.exports={createArchitect,deterministicProvider,factoryRequest,originFor};
