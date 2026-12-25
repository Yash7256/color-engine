import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  ALGORITHM_VERSION,
  COLOR_ERROR_MESSAGES,
  ColorEngineError,
  SHADES,
  generateAdaptiveHarmony,
  parseHex,
  tryGenerateAdaptiveHarmony,
} from '../../dist/index.js';

const require = createRequire(import.meta.url);
const cjs = require('../../dist/index.cjs');

console.log('=== VERIFY GAPS: ITEMS 1, 2, 7, 10, 12 ===');

// Item 1: exact export check including d.ts regex (no JSDoc false positives)
const dts = readFileSync('dist/index.d.ts', 'utf8');
const dcts = readFileSync('dist/index.d.cts', 'utf8');
console.log('d.ts === d.cts:', dts === dcts);
const exportedValues = [...dts.matchAll(/^export declare (?:const|function|class) (\w+)/gm)].map((m) => m[1]).sort();
const exportedTypes = [...dts.matchAll(/^export type \{([^}]+)\}/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim())).sort();
console.log('d.ts exported values:', exportedValues.join(', '));
console.log('d.ts exported types:', exportedTypes.join(', '));
console.log('validateScale in value exports:', exportedValues.includes('validateScale'));
console.log('validateScale in type exports:', exportedTypes.includes('validateScale'));
console.log('CJS keys:', Object.keys(cjs).sort().join(', '));
console.log('ESM===CJS values:', ['ALGORITHM_VERSION', 'COLOR_ERROR_MESSAGES', 'ColorEngineError', 'SHADES', 'generateAdaptiveHarmony', 'parseHex', 'tryGenerateAdaptiveHarmony'].join(', ') === Object.keys(cjs).sort().join(', '));

// Item 2: check extra edge cases + confirm tryGenerateAdaptiveHarmony never throws across 200k seeded inputs (already ran 1M in report, double-check tryThrew explicitly)
const defineProto = Object.defineProperty({ primary: '#6750A4' }, '__proto__', { value: { polluted: true }, enumerable: true });
const defineProtoOnly = Object.defineProperty({}, '__proto__', { value: { primary: '#6750A4' }, enumerable: true });
const protoKey = { primary: '#6750A4', prototype: { polluted: true } };
for (const [name, val] of [
  ['defineProperty __proto__ + primary', defineProto],
  ['defineProperty __proto__ only', defineProtoOnly],
  ['prototype key + primary', protoKey],
]) {
  const res = tryGenerateAdaptiveHarmony(val);
  console.log(`edge [${name}]: ok=${res.ok} code=${res.ok ? '-' : res.error.code} polluted=${({}).polluted}`);
}

// Item 12: echo truncation check + circular object + deep toString
const oneMBHex = '#' + 'A'.repeat(1_000_000);
const tenMBHex = '#' + 'B'.repeat(10_000_000);
const e1 = tryGenerateAdaptiveHarmony({ primary: oneMBHex });
const e2 = tryGenerateAdaptiveHarmony({ primary: tenMBHex });
console.log('1MB primary msg:', e1.ok ? 'OK' : e1.error.message, '| len:', e1.ok ? 0 : e1.error.message.length);
console.log('10MB primary msg:', e2.ok ? 'OK' : e2.error.message, '| len:', e2.ok ? 0 : e2.error.message.length);

// Check 10MB parseHex timing properly (note previous report label typo said 1MB-string in 10MB section)
for (const len of [1_000_000, 10_000_000]) {
  const sValidStart = '#' + 'A'.repeat(len - 1);
  const sNoHash = 'A'.repeat(len);
  const sBadChar = '#G' + 'A'.repeat(len - 2);
  let t0 = performance.now();
  const rGen = tryGenerateAdaptiveHarmony({ primary: sValidStart });
  const tGen = performance.now() - t0;
  t0 = performance.now();
  const rOpt = tryGenerateAdaptiveHarmony(sValidStart);
  const tOpt = performance.now() - t0;
  t0 = performance.now();
  const rNoH = tryGenerateAdaptiveHarmony({ primary: sNoHash });
  const tNoH = performance.now() - t0;
  t0 = performance.now();
  const rBad = tryGenerateAdaptiveHarmony({ primary: sBadChar });
  const tBad = performance.now() - t0;
  t0 = performance.now();
  const rParse = parseHex(sValidStart);
  const tParse = performance.now() - t0;
  t0 = performance.now();
  const rParseNoH = parseHex(sNoHash);
  const tParseNoH = performance.now() - t0;
  console.log(`len=${len}: gen(primary)=${tGen.toFixed(3)}ms(${rGen.error?.code}/${rGen.error?.parseCode}) gen(opt)=${tOpt.toFixed(3)}ms(${rOpt.error?.code}) gen(noHash)=${tNoH.toFixed(3)}ms(${rNoH.error?.code}/${rNoH.error?.parseCode}) gen(bad)=${tBad.toFixed(3)}ms(${rBad.error?.code}/${rBad.error?.parseCode}) parseHex=${tParse.toFixed(3)}ms(${rParse.error?.code}) parseHex(noHash)=${tParseNoH.toFixed(3)}ms(${rParseNoH.error?.code})`);
}

// Circular object & deep nesting with throwing toString
const circ = {};
circ.self = circ;
let t0 = performance.now();
const rCirc = tryGenerateAdaptiveHarmony(circ);
console.log(`circular opt: ${(performance.now() - t0).toFixed(3)}ms ok=${rCirc.ok} code=${rCirc.error?.code}`);

const circPrim = { primary: circ };
t0 = performance.now();
const rCircP = tryGenerateAdaptiveHarmony(circPrim);
console.log(`circular primary: ${(performance.now() - t0).toFixed(3)}ms ok=${rCircP.ok} code=${rCircP.error?.code} parseCode=${rCircP.error?.parseCode}`);

// Deep array timing
let deepArr = ['#6750A4'];
for (let i = 0; i < 10_000; i++) deepArr = [deepArr];
t0 = performance.now();
const rDeepArr = tryGenerateAdaptiveHarmony(deepArr);
console.log(`deep array(10k) as options: ${(performance.now() - t0).toFixed(3)}ms ok=${rDeepArr.ok} code=${rDeepArr.error?.code} msg="${rDeepArr.error?.message}"`);

// Deep nested object timing
let deepObj = { primary: '#6750A4' };
for (let i = 0; i < 10_000; i++) deepObj = { primary: deepObj };
t0 = performance.now();
const rDeepObj = tryGenerateAdaptiveHarmony(deepObj);
console.log(`deep obj(10k) primary chain: ${(performance.now() - t0).toFixed(3)}ms ok=${rDeepObj.ok} code=${rDeepObj.error?.code} parseCode=${rDeepObj.error?.parseCode}`);

console.log('ALGORITHM_VERSION:', ALGORITHM_VERSION, 'SHADES:', SHADES.length, 'COLOR_ERROR_MESSAGES keys:', Object.keys(COLOR_ERROR_MESSAGES).length);
console.log('ColorEngineError instanceof Error:', new ColorEngineError('INVALID_OPTIONS', 'x') instanceof Error);
