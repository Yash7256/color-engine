import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { generateAdaptiveHarmony } from '../../dist/index.js';

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const pwPath = process.argv[2];
const pw = require(pwPath);

const SEED = 0x57a6e6c4;
function mulberry32(s) {
  return function () {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hb(n) { return n.toString(16).toUpperCase().padStart(2, '0'); }

// Replicate exact conversion steps from src/core/color-conversion.ts to isolate the exact primitive!
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function probeColor(r8, g8, b8) {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const lr = srgbToLinear(r), lg = srgbToLinear(g), lb = srgbToLinear(b);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const okb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.sqrt(a * a + okb * okb);
  const atan2 = Math.atan2(okb, a);
  const h = (atan2 * 180) / Math.PI;
  const hNorm = ((h % 360) + 360) % 360;
  return { r, g, b, lr, lg, lb, l, m, s, l_, m_, s_, L, a, okb, C, atan2, h, hNorm };
}

// Compute compact non-float summary (shades + assignedShade + warnings) for every color in Node
const inputs = [];
for (let r = 0; r <= 255; r += 3) {
  const rb = hb(r);
  for (let g = 0; g <= 255; g += 3) {
    const gb = hb(g);
    for (let b = 0; b <= 255; b += 3) inputs.push('#' + rb + gb + hb(b));
  }
}
const golden = JSON.parse(readFileSync(resolve(repoRoot, 'tests/regression/golden.json'), 'utf8')).fixtures.map((f) => f.input);
inputs.push(...golden);
const rng = mulberry32(SEED);
for (let i = 0; i < 20_000; i++) inputs.push('#' + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)));

const bundleCode = readFileSync(resolve(repoRoot, 'dist/index.js'), 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module">
import { generateAdaptiveHarmony } from '/dist/index.js';
function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
window.__probe = function(r8, g8, b8) {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const lr = srgbToLinear(r), lg = srgbToLinear(g), lb = srgbToLinear(b);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const okb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.sqrt(a * a + okb * okb);
  const atan2 = Math.atan2(okb, a);
  const h = (atan2 * 180) / Math.PI;
  const hNorm = ((h % 360) + 360) % 360;
  return { r, g, b, lr, lg, lb, l, m, s, l_, m_, s_, L, a, okb, C, atan2, h, hNorm };
};
window.__checkMath = function() {
  return {
    pow_3_255: Math.pow((3/255 + 0.055)/1.055, 2.4),
    cbrt_test: Math.cbrt(0.000123456789),
    atan2_test: Math.atan2(-0.123456789, 0.098765432),
  };
};
window.__discreteHash = async function(seed, goldenInputs, randCount) {
  function m32(s){return function(){s|=0;s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
  function hb(n){return n.toString(16).toUpperCase().padStart(2,'0');}
  const inp=[];
  for(let r=0;r<=255;r+=3){const rb=hb(r);for(let g=0;g<=255;g+=3){const gb=hb(g);for(let b=0;b<=255;b+=3)inp.push('#'+rb+gb+hb(b));}}
  for(const x of goldenInputs) inp.push(x);
  const rng=m32(seed);
  for(let i=0;i<randCount;i++) inp.push('#'+hb(Math.floor(rng()*256))+hb(Math.floor(rng()*256))+hb(Math.floor(rng()*256)));
  const rows = [];
  for (let i = 0; i < inp.length; i++) {
    const res = generateAdaptiveHarmony({ primary: inp[i] });
    const sh = res.shades;
    rows.push(res.primary.assignedShade + ',' + sh[50]+sh[100]+sh[200]+sh[300]+sh[400]+sh[500]+sh[600]+sh[700]+sh[800]+sh[900]+sh[950] + ',' + res.primary.isAchromatic + ',' + res.metadata.warnings.map(w=>w.code+':'+(w.shade??'')).join(';'));
  }
  const enc = new TextEncoder().encode(rows.join('\\n'));
  const dig = await crypto.subtle.digest('SHA-256', enc);
  return { hex: [...new Uint8Array(dig)].map(x=>x.toString(16).padStart(2,'0')).join(''), sampleCount: rows.length };
};
window.__ready = true;
</script></body></html>`;

// Also compute discrete hash in Node
import { createHash } from 'node:crypto';
const nodeDiscreteHash = createHash('sha256');
for (let i = 0; i < inputs.length; i++) {
  if (i > 0) nodeDiscreteHash.update('\n');
  const res = generateAdaptiveHarmony({ primary: inputs[i] });
  const sh = res.shades;
  nodeDiscreteHash.update(res.primary.assignedShade + ',' + sh[50]+sh[100]+sh[200]+sh[300]+sh[400]+sh[500]+sh[600]+sh[700]+sh[800]+sh[900]+sh[950] + ',' + res.primary.isAchromatic + ',' + res.metadata.warnings.map(w=>w.code+':'+(w.shade??'')).join(';'));
}
const nodeDiscHex = nodeDiscreteHash.digest('hex');
console.log('Node discrete SHA-256 (assignedShade + 11 HEX + isAchromatic + warning codes/shades):', nodeDiscHex);
console.log('Node math probes:', {
  pow_3_255: Math.pow((3/255 + 0.055)/1.055, 2.4),
  cbrt_test: Math.cbrt(0.000123456789),
  atan2_test: Math.atan2(-0.123456789, 0.098765432),
});

const server = createServer((req, res) => {
  if (req.url === '/dist/index.js') {
    res.writeHead(200, { 'content-type': 'application/javascript' });
    res.end(bundleCode);
  } else {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(html);
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const testColors = [
  ['#000003', 0, 0, 3],
  ['#6750A4', 103, 80, 164],
  ['#000621', 0, 6, 33],
];

for (const [name, bt] of [['chromium', pw.chromium], ['firefox', pw.firefox], ['webkit', pw.webkit]]) {
  const b = await bt.launch({ headless: true });
  const p = await b.newPage();
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__ready === true);
  const math = await p.evaluate(() => window.__checkMath());
  const disc = await p.evaluate(([s, g, rc]) => window.__discreteHash(s, g, rc), [SEED, golden, 20_000]);
  console.log(`\n[${name}] math probes:`, math);
  console.log(`[${name}] discrete SHA-256: ${disc.hex} (=== Node: ${disc.hex === nodeDiscHex})`);
  for (const [hex, r8, g8, b8] of testColors) {
    const np = probeColor(r8, g8, b8);
    const bp = await p.evaluate(([r, g, b]) => window.__probe(r, g, b), [r8, g8, b8]);
    const diffFields = Object.keys(np).filter((k) => np[k] !== bp[k]);
    console.log(`[${name}] trace ${hex}: first diffs = ${diffFields.map((k) => `${k}(node=${np[k]}, br=${bp[k]})`).join(', ') || 'NONE'}`);
  }
  await b.close();
}
server.close();
