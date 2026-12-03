'use strict';

const assert = require('node:assert/strict');
const G = require('./grammar.cjs');

const schema = 'irge.research.autoregressive-floorplan/1';
const seed = 33051;
const epochs = 36;
const timeLimitMs = 35000;

function random(seedValue) {
  let state = seedValue >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function vector(intent, event) {
  const b = intent.brief;
  const root = Math.sqrt(b.area);
  const width = intent.maxWidth === null ? 0 : G.clamp(intent.maxWidth / root, .4, 2) - 1;
  const depth = intent.maxDepth === null ? 0 : G.clamp(intent.maxDepth / root, .4, 2) - 1;
  const features = [
    1, (b.area - 120) / 80, (b.bed - 3) / 2, b.bath - 2, Number(b.utility),
    width, depth, Number(intent.maxWidth !== null), Number(intent.maxDepth !== null), Number(intent.allowRotation),
    Number(event.family === 'cross'), Number(event.family === 'straight'),
    (event.position ?? 0) / 5, (event.bandCount ?? 0) / 5, event.priorValue, event.span ?? 0,
    ...event.remaining.map((n, i) => n / [1, 1, 5, 3, 1][i]),
    ...[-1, 0, 1, 2, 3, 4, 5].map(i => Number(event.previous === i)),
    ...G.groups.map(group => Number(event.group === group)),
    ...G.roles.map(role => Number(event.role === role)),
    Number(b.bath > 1 && event.remaining[3] === b.bath),
    Number(event.group === 'left') * event.remaining[2] / 5,
    Number(event.group === 'right') * event.remaining[2] / 5,
  ];
  return features;
}

function probabilities(head, x, allowed, temperature = 1) {
  const scores = allowed.map(i => {
    const w = head[i];
    let total = 0;
    for (let k = 0; k < x.length; k++) total += w[k] * x[k];
    return total / temperature;
  });
  const max = Math.max(...scores);
  const exp = scores.map(s => Math.exp(s - max));
  const total = G.sum(exp);
  return exp.map(value => value / total);
}

function actions(rows) {
  const out = [];
  for (const row of rows) {
    const intent = G.normalize(row.brief);
    G.trace(intent, row.plan, (event, target) => {
      if (event.allowed.length > 1) out.push({
        stage: event.stage, allowed: event.allowed, x: vector(intent, event), index: event.allowed.indexOf(target),
      });
    });
  }
  return out;
}

function loss(weights, examples) {
  const byHead = {};
  let total = 0;
  for (const item of examples) {
    const nll = -Math.log(Math.max(1e-15, probabilities(weights[item.stage], item.x, item.allowed)[item.index]));
    const head = byHead[item.stage] ??= { count: 0, sum: 0 };
    head.count++;
    head.sum += nll;
    total += nll;
  }
  return { mean: total / examples.length, byHead: Object.fromEntries(Object.entries(byHead)
    .map(([key, h]) => [key, h.sum / h.count])) };
}

function train(trainRows, validationRows) {
  const started = performance.now();
  const training = actions(trainRows), validation = actions(validationRows);
  assert(training.length > 500 && validation.length > 100);
  const inputSize = training[0].x.length;
  const blank = count => Array.from({ length: count }, () => Array(inputSize).fill(0));
  const weights = Object.fromEntries(G.stages.map(stage =>
    [stage, blank(stage === 'family' ? 2 : stage === 'room' ? 6 : G.bins)]));
  const rng = random(seed);
  const order = training.map((_, i) => i);
  const history = [];
  let bestScore = Infinity, checkpoint;
  for (let epoch = 1; epoch <= epochs && performance.now() - started < timeLimitMs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rate = .045 / Math.sqrt(1 + epoch / 8);
    let online = 0;
    for (const i of order) {
      const item = training[i];
      const head = weights[item.stage];
      const probs = probabilities(head, item.x, item.allowed);
      online -= Math.log(Math.max(1e-15, probs[item.index]));
      item.allowed.forEach((classIndex, j) => {
        const w = head[classIndex];
        const gradient = rate * (Number(j === item.index) - probs[j]);
        for (let k = 0; k < w.length; k++) w[k] += gradient * item.x[k] - (k ? rate * .00045 * w[k] : 0);
      });
    }
    const validationLoss = loss(weights, validation);
    history.push({ epoch, trainOnlineNll: online / training.length, validationNll: validationLoss.mean,
      validationHeadNll: validationLoss.byHead });
    if (validationLoss.mean < bestScore) {
      bestScore = validationLoss.mean;
      checkpoint = { schema, seed, epoch, inputSize, weights: structuredClone(weights) };
    }
  }
  assert(checkpoint && Number.isFinite(bestScore), 'No finite checkpoint');
  return { checkpoint, history, trainActions: training.length, validationActions: validation.length,
    milliseconds: performance.now() - started };
}

function choose(probabilities, rng) {
  let remainder = rng();
  for (let i = 0; i < probabilities.length - 1; i++) {
    remainder -= probabilities[i];
    if (remainder < 0) return i;
  }
  return probabilities.length - 1;
}

function action(intent, checkpoint, rng, event) {
  const temperature = event.stage === 'family' || event.stage === 'room' ? .90 : .85;
  const index = event.allowed.length === 1 ? event.allowed[0] : event.allowed[checkpoint ?
    choose(probabilities(checkpoint.weights[event.stage], vector(intent, event), event.allowed, temperature), rng) :
    Math.floor(rng() * event.allowed.length)];
  return { index, value: G.ranges[event.stage] ? G.binValue(event.stage, index, rng()) : undefined };
}

function propose(intent, checkpoint, rng) {
  if (checkpoint) assert.equal(checkpoint.schema, schema, 'Unsupported checkpoint');
  return G.walk(intent, event => action(intent, checkpoint, rng, event));
}

module.exports = { schema, seed, epochs, timeLimitMs, random, train, action, propose };
