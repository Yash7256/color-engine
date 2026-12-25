import { converter } from 'culori';
import { performance } from 'node:perf_hooks';

import {
  isLinearRgbInGamut,
  oklabToLinearRgb,
  oklchToOklab,
} from '../../src/core/color-conversion.ts';
import { GAMUT_EPSILON, GAMUT_FIT_TOLERANCE } from '../../src/core/gamut-mapping.ts';
import {
  fitChromaToGamut,
  isInGamut,
  maxChromaAt,
} from '../../src/core/gamut-mapping.ts';
import { normalizeHue } from '../../src/core/color-math.ts';
import type { OKLCH } from '../../src/core/color-types.ts';

const toLrgb = converter('lrgb') as (color: unknown) => { r?: number; g?: number; b?: number } | undefined;

function strictInGamut(color: OKLCH): boolean {
  if (!Number.isFinite(color.l) || !Number.isFinite(color.c) || !Number.isFinite(color.h)) return false;
  if (color.l <= 0 || color.l >= 1) return color.c === 0;
  if (color.c <= 0) return true;
  const linear = oklabToLinearRgb(
    oklchToOklab({ l: color.l, c: color.c, h: normalizeHue(color.h) }),
  );
  return isLinearRgbInGamut(linear);
}

function referenceInGamut(l: number, c: number, h: number): boolean {
  const rgb = toLrgb({ mode: 'oklch', l, c, h });
  if (rgb === undefined) return false;
  const { r, g, b } = rgb;
  return (
    typeof r === 'number' &&
    typeof g === 'number' &&
    typeof b === 'number' &&
    r >= -1e-12 && r <= 1 + 1e-12 &&
    g >= -1e-12 && g <= 1 + 1e-12 &&
    b >= -1e-12 && b <= 1 + 1e-12
  );
}

function referenceMax(l: number, h: number): number {
  let low = 0;
  let high = 0.5;
  for (let step = 0; step < 48; step += 1) {
    const mid = (low + high) / 2;
    if (referenceInGamut(l, mid, h)) low = mid;
    else high = mid;
  }
  return low;
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const examples: OKLCH[] = [
  { l: 0.040562242735, c: 0.454896047595, h: -12.72067 },
  { l: 0.013793747406, c: 0.444567541825, h: -281.856813 },
  { l: 0.015187446494, c: 0.329797957093, h: -673.773653 },
  { l: 0.023877342232, c: 0.25145771727, h: 71.911835 },
  { l: 0.016371233156, c: 0.27151194925, h: 176.840517 },
];

console.log('=== A diagnostic: strict vs epsilon gamut semantics ===');
console.log(`GAMUT_EPSILON=${GAMUT_EPSILON} GAMUT_FIT_TOLERANCE=${GAMUT_FIT_TOLERANCE}`);
for (const input of examples) {
  const fitted = fitChromaToGamut(input);
  const ref = referenceMax(input.l, input.h);
  console.log(`\ninput L=${input.l.toFixed(9)} C=${input.c.toFixed(9)} h=${input.h.toFixed(6)}`);
  console.log(`  fitted C=${fitted.c.toFixed(12)} production max=${maxChromaAt(input.l, input.h).toFixed(12)} culori ref=${ref.toFixed(12)}`);
  console.log(`  fitted strict=${strictInGamut(fitted)} epsilon=${isInGamut(fitted)}`);
  for (const delta of [0, 1e-6, GAMUT_FIT_TOLERANCE, 2 * GAMUT_FIT_TOLERANCE, 4 * GAMUT_FIT_TOLERANCE]) {
    const probe = { ...fitted, c: fitted.c + delta };
    console.log(
      `  +${delta.toExponential(0)}: strict=${strictInGamut(probe)} epsilon=${isInGamut(probe)} ` +
        `refAbove=${referenceInGamut(input.l, probe.c, input.h)}`,
    );
  }
}

const started = performance.now();
const next = mulberry32(0x5eedc0de);
let epsilonIn = 0;
let strictIn = 0;
let changedInputs = 0;
let changedEpsilonOnly = 0;
let strictMaxViolations = 0;
let epsilonMaxViolations = 0;
let outOfGamutStrictMaxViolations = 0;
let outOfGamutEpsilonMaxViolations = 0;
const SAMPLES = 100_000;
for (let index = 0; index < SAMPLES; index += 1) {
  const input: OKLCH = { l: next(), c: next() * 0.5, h: -720 + next() * 1800 };
  const wasEpsilon = isInGamut(input);
  const wasStrict = strictInGamut(input);
  if (wasEpsilon) epsilonIn += 1;
  if (wasStrict) strictIn += 1;
  const fitted = fitChromaToGamut(input);
  if (!Object.is(fitted.c, input.c)) {
    changedInputs += 1;
    if (wasEpsilon && !wasStrict) changedEpsilonOnly += 1;
  }
  const probe = { ...fitted, c: fitted.c + 2 * GAMUT_FIT_TOLERANCE };
  if (strictInGamut(probe)) strictMaxViolations += 1;
  if (isInGamut(probe)) epsilonMaxViolations += 1;
  if (!wasStrict && fitted.c < input.c) {
    if (strictInGamut(probe)) outOfGamutStrictMaxViolations += 1;
    if (isInGamut(probe)) outOfGamutEpsilonMaxViolations += 1;
  }
}
console.log(`\nRandom classification (${SAMPLES.toLocaleString('en-US')} samples, ${((performance.now() - started) / 1000).toFixed(2)}s):`);
console.log(`  epsilon-in-gamut=${epsilonIn} strict-in-gamut=${strictIn}`);
console.log(`  fitted C changed=${changedInputs}; changed while epsilon-in but not strict-in=${changedEpsilonOnly}`);
console.log(`  fitted C + 2*tolerance strict-in=${strictMaxViolations}; epsilon-in=${epsilonMaxViolations}`);
console.log(`  out-of-gamut inputs only: strict-in=${outOfGamutStrictMaxViolations}; epsilon-in=${outOfGamutEpsilonMaxViolations}`);
