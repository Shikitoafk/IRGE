const assert=require('node:assert/strict');
const {parse,planActions}=require('./brief.js');
for(const s of ['Убери котельную','Убрать котельную','Не добавляй котельную','Без отдельной котельной','Котельную убрать','Удали отдельную котельную','Без котельной','Котельная не нужна']) assert.equal(parse(s).utility,false,s);
for(const s of ['Добавь котельную','Отдельная котельная нужна'])assert.equal(parse(s).utility,true,s);
for(const s of ['2 этажа','Сделай 2-й этаж','Сделай 3–й этаж','второй этаж','двухэтажный дом','4-ый этаж'])assert.equal(parse(s).unsupportedFloor,true,s);
for(const s of ['Один этаж','1-й этаж','4 спальни'])assert.equal(parse(s).unsupportedFloor,undefined,s);
assert.deepEqual(parse('180 м², три спальни, два санузла, убери котельную'),{area:180,bed:3,bath:2,utility:false});
assert.equal(parse('Да, нужна','utility').utility,true);
assert.equal(parse('Нет, не нужна','utility').utility,false);
for(let area=65;area<=240;area++)for(const utility of [true,false]){
 const result=planActions({area,utility});
 assert.equal(parse(result.at(-2)).utility,!utility);
 assert.equal(result.at(-1),'Начать заново');
 if(area===240) assert.equal(result.length,2);
 else assert.ok(parse(result[0]).area>area);
}
console.log('Brief parser and quick actions: regression checks passed.');
