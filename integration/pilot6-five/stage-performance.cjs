'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { allowInterruptedRetry } = require('../pilot5/package.cjs');

const expected = {
  'factory-queue.cjs': '165ce46ea794532ae8e3b163bb840618ff927f0d56b34d6049329f9d3a439be6',
  'generation.cjs': '1a5bd3369e6a0c92eaec0150eda94eb8dce4f1532b7eafc3f4963f5182a8a313',
  'house-previews.cjs': '00ee0df1cad8a0913c4abf12fe7438088befbe014e2c38de294af5b61d98f589',
  'generation-worker.cjs': 'f619a6ebd254acc91334bdc4d55c46847ad617ea74345b60ed563ff4d6589019'
};

function main(inputArg, outputArg) {
  assert(inputArg && outputArg, 'Usage: stage-performance.cjs <extracted Pilot 6 package> <new output directory>');
  const input = path.resolve(inputArg);
  const output = path.resolve(outputArg);
  assert(!fs.existsSync(output), 'Choose a new output directory');
  for (const [name, digest] of Object.entries(expected)) {
    const bytes = fs.readFileSync(path.join(input, 'release', 'backend', name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Unexpected packaged baseline for ' + name);
  }
  fs.cpSync(input, output, { recursive: true, force: false, errorOnExist: true });
  const backend = path.join(output, 'release', 'backend');
  for (const name of Object.keys(expected)) {
    fs.copyFileSync(path.join(__dirname, '../customer-generation', name), path.join(backend, name));
  }
  allowInterruptedRetry(backend);
  console.log(output);
}

try { main(...process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
