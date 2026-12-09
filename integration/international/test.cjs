'use strict';

const assert = require('node:assert/strict');
const units = require('../../locale.js');
const budget = require('../../budget.js');
const { parseBriefDescription } = require('../../brief.js');

for (const area of [45, 60, 72, 85, 120, 150, 240]) {
  assert.equal(units.areaMeters(units.areaInput(area, true), true), area);
  assert.equal(units.areaMeters(units.areaInput(area, false), false), area);
}
assert.equal(units.areaInput(72, true), 775);
assert.equal(units.lengthMeters('65.62', true), 20);
assert.equal(units.lengthMeters(units.lengthInput(20, true), true), 20);
assert.equal(units.lengthMeters('65′ 7″', true), 19.99);
assert.equal(units.lengthMeters('6 ft 8 in', true), 2.03);
assert.equal(units.feetAndInches(1.826), '6′ 0″');
for (const invalid of ['', 'six feet', '65′ 12″', '60 sq ft', '-2']) {
  assert(Number.isNaN(units.lengthMeters(invalid, true)), invalid);
}
assert.deepEqual(parseBriefDescription('1,300 sq ft, three bedrooms, two bathrooms, no mechanical room'), {
  area: 121, bed: 3, bath: 2, utility: false
});
assert.equal(parseBriefDescription('I need a two-story home').unsupportedFloor, true);
assert.equal(parseBriefDescription('72 м², две спальни и один санузел').area, 72);

const plan = { area: 72, width: 8, depth: 9, height: 2.75 };
const quote = {
  city: 'Example region', scope: 'warm-shell', material: 'frame',
  materialsLow: 115, materialsHigh: 135, laborLow: 55, laborHigh: 65
};
const squareFeet = 72 / 0.3048 ** 2;
assert.equal(budget.areaEstimate(175, plan, 'USD'), Math.round(175 * squareFeet));
assert.equal(budget.areaEstimate(175, plan, 'KZT'), 175 * 72);
const estimate = budget.estimate(quote, plan, 'USD');
assert.equal(estimate.status, 'quoted');
assert.equal(estimate.q.footprint, 72);
assert.equal(Math.round(estimate.total[0]), Math.round(170 * squareFeet));
assert.equal(budget.estimate({ ...quote, city: '' }, plan, 'USD').status, 'no-rates');
assert.equal(budget.estimate({ ...quote, materialsHigh: '' }, plan, 'USD').status, 'no-rates');

console.log('PASS canonical metric round trips, inches, both brief parsers, and currency-specific regional rate arithmetic');
