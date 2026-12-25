import { performance } from 'node:perf_hooks';

import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment.ts';
import {
  CHROMA_RATIO_CAP,
  CHROMA_WEIGHTS,
  SHADES,
} from '../../src/adaptive-harmony/constants.ts';
import type { Shade } from '../../src/adaptive-harmony/constants.ts';

// Independent copy of the documented weight table and cap. These values are
// intentionally hardcoded rather than imported from production constants.
const REFERENCE_SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const REFERENCE_WEIGHTS: Readonly<Record<Shade, number>> = {
  50: 0.15,
  100: 0.3,
  200: 0.5,
  300: 0.7,
  400: 0.88,
  500: 1.0,
  600: 1.0,
  700: 0.92,
  800: 0.8,
  900: 0.65,
  950: 0.5,
};
const REFERENCE_CAP = 1.5;

const PRIMARY_SAMPLES = [
  0,
  1e-12,
  0.001,
  0.12,
  0.37,
  1,
  -0.2,
  Number.NaN,
  Number.POSITIVE_INFINITY,
];

function fmt(value: number, digits = 9): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function expectedAdjust(
  primaryC: number,
  slot: Shade,
  shade: Shade,
  isAchromatic: boolean,
): number {
  if (isAchromatic || !Number.isFinite(primaryC) || primaryC <= 0) return 0;
  const ratio = Math.min(REFERENCE_CAP, REFERENCE_WEIGHTS[shade] / REFERENCE_WEIGHTS[slot]);
  return primaryC * ratio;
}

function close(a: number, b: number): boolean {
  if (Object.is(a, b)) return true;
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= 1e-12 * scale;
}

function recordFailure(
  failures: Map<string, number>,
  examples: Map<string, string>,
  code: string,
  detail: string,
): void {
  failures.set(code, (failures.get(code) ?? 0) + 1);
  if (!examples.has(code)) examples.set(code, detail);
}

console.log('=== B1: full 11x11 chroma adjustment matrix ===');
const started = performance.now();
const failures = new Map<string, number>();
const examples = new Map<string, string>();
let comparisons = 0;
let maxAbsError = 0;
let worst = '';

for (const isAchromatic of [false, true]) {
  for (const primaryC of PRIMARY_SAMPLES) {
    for (const slot of REFERENCE_SHADES) {
      for (const shade of REFERENCE_SHADES) {
        const actual = adjustChroma(primaryC, slot, shade, isAchromatic);
        const expected = expectedAdjust(primaryC, slot, shade, isAchromatic);
        comparisons += 1;
        if (!close(actual, expected)) {
          recordFailure(
            failures,
            examples,
            'MATRIX_MISMATCH',
            `primaryC=${fmt(primaryC)} slot=${slot} shade=${shade} achromatic=${isAchromatic} actual=${fmt(actual, 12)} expected=${fmt(expected, 12)}`,
          );
        }
        if (Number.isFinite(actual) && Number.isFinite(expected)) {
          const error = Math.abs(actual - expected);
          if (error > maxAbsError) {
            maxAbsError = error;
            worst = `primaryC=${fmt(primaryC)} slot=${slot} shade=${shade} achromatic=${isAchromatic}`;
          }
        }
        if (actual < 0 || !Number.isFinite(actual)) {
          recordFailure(
            failures,
            examples,
            'INVALID_OUTPUT',
            `primaryC=${fmt(primaryC)} slot=${slot} shade=${shade} actual=${fmt(actual, 12)}`,
          );
        }
      }
    }
  }
}

console.log(`Comparisons: ${comparisons.toLocaleString('en-US')}`);
console.log(`Max absolute error vs independent formula: ${maxAbsError.toExponential(3)} at ${worst}`);
console.log(`Failures: ${failures.size === 0 ? 'none' : [...failures.entries()].map(([k, v]) => `${k}=${v}`).join(', ')}`);
for (const [code, detail] of examples) console.log(`  ${code}: ${detail}`);

console.log('\nMatrix at primaryC=0.12, achromatic=false (ratio -> adjusted chroma):');
const columns = REFERENCE_SHADES.map((shade) => String(shade).padStart(17)).join('');
console.log(`slot/shade${columns}`);
for (const slot of REFERENCE_SHADES) {
  const cells = REFERENCE_SHADES.map((shade) => {
    const actual = adjustChroma(0.12, slot, shade, false);
    const ratio = actual / 0.12;
    return `${fmt(ratio, 4)}->${fmt(actual, 6)}`.padStart(17);
  }).join('');
  console.log(`${String(slot).padStart(9)}${cells}`);
}

console.log('\n=== B2: cap behavior ===');
let rawRatioAboveCap = 0;
let cappedCells = 0;
let capEquals = 0;
const capExamples: string[] = [];
for (const slot of REFERENCE_SHADES) {
  for (const shade of REFERENCE_SHADES) {
    const raw = REFERENCE_WEIGHTS[shade] / REFERENCE_WEIGHTS[slot];
    const actual = adjustChroma(0.12, slot, shade, false);
    const expected = Math.min(REFERENCE_CAP, raw) * 0.12;
    if (raw > REFERENCE_CAP) {
      rawRatioAboveCap += 1;
      cappedCells += 1;
      if (capExamples.length < 8) {
        capExamples.push(`slot=${slot} shade=${shade} raw=${fmt(raw, 6)} actual=${fmt(actual, 9)}`);
      }
    }
    if (Math.min(REFERENCE_CAP, raw) === REFERENCE_CAP) capEquals += 1;
    if (!close(actual, expected)) {
      recordFailure(
        failures,
        examples,
        'CAP_MISMATCH',
        `slot=${slot} shade=${shade} actual=${fmt(actual, 12)} expected=${fmt(expected, 12)}`,
      );
    }
  }
}
console.log(`CHROMA_RATIO_CAP production=${CHROMA_RATIO_CAP} reference=${REFERENCE_CAP}`);
console.log(`Cells with raw ratio > cap: ${rawRatioAboveCap}; capped cells: ${cappedCells}; cells at cap: ${capEquals}`);
for (const entry of capExamples) console.log(`  ${entry}`);

console.log('\n=== B3: edge behavior and runtime immutability ===');
console.log(`Primary slot identity: ${REFERENCE_SHADES.every((shade) => adjustChroma(0.12, shade, shade, false) === 0.12)}`);
console.log(`Achromatic all-zero: ${REFERENCE_SHADES.every((slot) => REFERENCE_SHADES.every((shade) => adjustChroma(1, slot, shade, true) === 0))}`);
console.log(`Negative primary C -> 0: ${adjustChroma(-1, 500, 700, false)}`);
console.log(`NaN primary C -> 0: ${adjustChroma(Number.NaN, 500, 700, false)}`);
console.log(`Infinite primary C -> 0: ${adjustChroma(Number.POSITIVE_INFINITY, 500, 700, false)}`);
console.log(`Object.isFrozen(SHADES)=${Object.isFrozen(SHADES)}`);
console.log(`Object.isFrozen(CHROMA_WEIGHTS)=${Object.isFrozen(CHROMA_WEIGHTS)}`);

const before = CHROMA_WEIGHTS[50];
const writeResult = Reflect.set(CHROMA_WEIGHTS, 50, before + 0.01);
const changed = CHROMA_WEIGHTS[50] !== before;
if (changed) Reflect.set(CHROMA_WEIGHTS, 50, before);
console.log(`Reflect.set(CHROMA_WEIGHTS, 50, ...): result=${writeResult} changed=${changed} restored=${CHROMA_WEIGHTS[50] === before}`);

console.log(`\nTotal time: ${((performance.now() - started) / 1000).toFixed(3)}s`);
if (failures.size > 0) {
  console.log(`FINAL: FAIL (${[...failures.entries()].map(([k, v]) => `${k}=${v}`).join(', ')})`);
} else {
  console.log('FINAL: PASS');
}
