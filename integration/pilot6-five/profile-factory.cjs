'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const round = value => Math.round(value * 1000);

function profile(data) {
  const capture = read(path.join(data, 'previews/capture-timings.json'));
  const offer = read(path.join(data, 'evidence/original-offer.json'));
  const db = new DatabaseSync(path.join(data, 'factory/factory.sqlite'), { readOnly: true });
  try {
    const query = db.prepare('SELECT output,updated_at FROM jobs WHERE id=? AND state=\'built\'');
    const results = offer.rows.map(({ spec }) => {
      const hash = spec.hash;
      const job = query.get('house-' + hash);
      const dir = path.join(data, 'factory/bundles', JSON.parse(job.output).artifactId, 'house-' + hash);
      const reportFile = path.join(dir, 'build-report.json');
      const report = read(reportFile);
      const manifest = read(path.join(dir, 'house-assets.json'));
      const log = fs.readFileSync(path.join(dir, 'blender.log'), 'utf8');
      const clock = text => {
        const line = log.split(/\r?\n/).find(line => line.startsWith('[pbr') && line.includes(text));
        return round(Number(/^\[pbr\s+([\d.]+)s\]/.exec(line)?.[1]));
      };
      const bakingAt = clock('baking 2048');
      const bakeEnd = clock('baked in');
      const denoisedAt = clock('denoised');
      const adjustedAt = clock('lightmap scale');
      const gltfExportMs = [...log.matchAll(/Finished glTF 2\.0 export in ([\d.]+) s/g)].map(item => round(Number(item[1])));
      const post = capture.houses.find(item => item.geometryHash === hash);
      const values = { hash, blenderMs: report.totalMs, sceneAndUvMs: bakingAt, cyclesBakeMs: report.bakeMs,
        denoiseWindowMs: denoisedAt - bakeEnd, lightmapAdjustWindowMs: adjustedAt - denoisedAt,
        gltfExportMs, restOfExportAndSetupMs: report.totalMs - adjustedAt - gltfExportMs.reduce((a,b) => a+b, 0),
        blenderReportToVerifiedManifestMs: manifest.factoryBuiltAt - Math.round(fs.statSync(reportFile).mtimeMs),
        verifiedManifestToSqliteCommitMs: job.updated_at - manifest.factoryBuiltAt,
        capture: { totalMs: post.totalMs, checkedMs: post.checkedMs, firstFrameMs: post.firstFrameMs,
          exteriorShotAndEncodeMs: post.exterior.ms, interiorShotAndEncodeMs: post.interior.ms } };
      assert(bakingAt > 0 && denoisedAt >= bakeEnd && gltfExportMs.length === 2);
      return values;
    });
    return { matchMs: offer.matchMs, timingGranularityMs: 100, builds: results };
  } finally { db.close(); }
}

const [directory, output] = process.argv.slice(2);
assert(directory, 'Usage: profile-factory.cjs <accepted raw Q72 data> [report.json]');
const result = JSON.stringify(profile(path.resolve(directory)), null, 2) + '\n';
if (output) fs.writeFileSync(output, result);
else process.stdout.write(result);
