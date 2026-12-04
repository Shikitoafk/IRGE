'use strict';

const fs = require('node:fs');
const assert = require('node:assert/strict');

const [training, output] = process.argv.slice(2);
assert(training && output, 'Usage: plot-curves.cjs <training.json> <training-curves.svg>');
const {arms, epochs} = JSON.parse(fs.readFileSync(training, 'utf8'));
const colors = {linear: '#636a76', mlp: '#2a6f94', gru: '#247e61', 'gru-quality': '#9c472a', 'mlp-quality': '#6f4299'};
const x = epoch => 68 + 418 * (epoch - 1) / Math.max(1, epochs - 1);
const domainStart = .9, domainEnd = 1.9;
const y = nll => 354 - 260 * (nll - domainStart) / (domainEnd - domainStart);
const labels = Object.keys(colors).filter(name => arms[name]);
const h = [1.0, 1.2, 1.4, 1.6, 1.8];
const lines = labels.map((name, i) => {
  const history = arms[name].history, color = colors[name];
  const series = ['train', 'validation'].map(metric => {
    const points = history.map(item => x(item.epoch).toFixed(1) + ',' + y(item[metric].nll).toFixed(1)).join(' ');
    const dash = metric === 'train' ? ' stroke-dasharray="4 5" opacity=".64"' : '';
    return `<polyline fill="none" stroke="${color}" stroke-width="2.6"${dash} points="${points}"/>`;
  }).join('');
  const mark = 124 + i * 30;
  const nll = history.at(-1).validation.nll.toFixed(3);
  return series + `<path d="M516 ${mark}h16" stroke="${color}" stroke-width="3"/>` +
    `<text x="539" y="${mark + 5}" font-size="13">${name} · ${nll}</text>`;
});
const tickMarks = Array.from({length: epochs}, (_, i) =>
  `<text x="${x(i + 1)}" y="378" text-anchor="middle" font-size="11">${i + 1}</text>`);
const grids = h.map(value => `<path d="M68 ${y(value)}H486" stroke="#dedfd9"/>` +
  `<text x="59" y="${y(value) + 4}" text-anchor="end" font-size="11">${value.toFixed(1)}</text>`);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 430" role="img" aria-labelledby="title desc">
<title id="title">Pilot 6 training and validation curves</title><desc id="desc">Masked action negative log-likelihood by epoch. Solid lines represent validation.</desc>
<rect width="720" height="430" fill="#faf9f5"/><g font-family="Segoe UI, Arial, sans-serif" fill="#283631">
<text x="43" y="42" font-size="24" font-weight="600">Pilot 6 learning curves</text>
<text x="43" y="65" font-size="13">Masked action NLL · lower is better</text>
${grids.join('')}
${tickMarks.join('')}
<text x="275" y="407" text-anchor="middle" font-size="13">Epoch</text>
<text x="516" y="97" font-size="12">Final validation NLL</text>
${lines.join('')}
<text x="516" y="301" font-size="11">Solid · validation</text>
<text x="516" y="319" font-size="11">Dashed · training</text>
</g></svg>\n`;
fs.writeFileSync(output, svg);
