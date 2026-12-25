import { converter } from 'culori';
import { performance } from 'node:perf_hooks';

import { GAMUT_EPSILON, GAMUT_FIT_TOLERANCE, fitChromaToGamut, isInGamut, maxChromaAt } from '../../src/core/gamut-mapping.ts';
import type { OKLCH } from '../../src/core/color-types.ts';

interface CuloriLrgb {
  r?: number;
  g?: number;
  b?: number;
}

interface DeviationCase {
  l: number;
  h: number;
  production: number;
  reference: number;
  deviation: number;
}

const toLrgb = converter('lrgb') as (color: unknown) => CuloriLrgb | undefined;
const COARSE_STEP = 1e-4;
const COARSE_MAX_INDEX = 5000;
const REFINE_ITERATIONS = 24;

function fmt(value: number, digits = 9): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function fmtColor(color: OKLCH): string {
  return `{l:${fmt(color.l, 12)}, c:${fmt(color.c, 12)}, h:${fmt(color.h, 6)}}`;
}

/** Independent gamut test, built on culori's linear-sRGB conversion. */
function referenceInGamut(l: number, c: number, h: number): boolean {
  const converted = toLrgb({ mode: 'oklch', l, c, h });
  if (converted === undefined) return false;
  const { r, g, b } = converted;
  return (
    typeof r === 'number' &&
    typeof g === 'number' &&
    typeof b === 'number' &&
    Number.isFinite(r) &&
    Number.isFinite(g) &&
    Number.isFinite(b) &&
    r >= -GAMUT_EPSILON &&
    r <= 1 + GAMUT_EPSILON &&
    g >= -GAMUT_EPSILON &&
    g <= 1 + GAMUT_EPSILON &&
    b >= -GAMUT_EPSILON &&
    b <= 1 + GAMUT_EPSILON
  );
}

/** Independent brute force: 1e-4 scan followed by bisection refinement. */
function bruteForceMaxChroma(l: number, h: number): number {
  if (!Number.isFinite(l) || !Number.isFinite(h) || l <= 0 || l >= 1) return 0;

  let lastInside = 0;
  for (let index = 1; index <= COARSE_MAX_INDEX; index += 1) {
    const c = index * COARSE_STEP;
    if (referenceInGamut(l, c, h)) {
      lastInside = c;
    } else {
      let low = lastInside;
      let high = c;
      for (let iteration = 0; iteration < REFINE_ITERATIONS; iteration += 1) {
        const mid = (low + high) / 2;
        if (referenceInGamut(l, mid, h)) low = mid;
        else high = mid;
      }
      return low;
    }
  }
  return COARSE_MAX_INDEX * COARSE_STEP;
}

function item1(): void {
  console.log('=== A1: maxChromaAt vs independent culori brute force ===');
  console.log(`Grid: L=0.01..0.99 step 0.01 (99), h=0..359 step 1 (360), ${99 * 360} cases`);
  const started = performance.now();
  const cases: DeviationCase[] = [];
  let maxDeviation = -1;
  let worst: DeviationCase | undefined;
  let globalRef = -1;
  let globalRefL = Number.NaN;
  let globalRefH = Number.NaN;
  let globalProd = -1;
  let globalProdL = Number.NaN;
  let globalProdh = Number.NaN;

  for (let li = 1; li <= 99; li += 1) {
    const l = li / 100;
    for (let h = 0; h < 360; h += 1) {
      const production = maxChromaAt(l, h);
      const reference = bruteForceMaxChroma(l, h);
      const deviation = Math.abs(production - reference);
      if (deviation > maxDeviation) {
        maxDeviation = deviation;
        worst = { l, h, production, reference, deviation };
      }
      if (reference > globalRef) {
        globalRef = reference;
        globalRefL = l;
        globalRefH = h;
      }
      if (production > globalProd) {
        globalProd = production;
        globalProdL = l;
        globalProdh = h;
      }
      cases.push({ l, h, production, reference, deviation });
    }
    if (li % 10 === 0 || li === 99) {
      process.stdout.write(`  progress ${li}/99 L=${l.toFixed(2)} elapsed=${((performance.now() - started) / 1000).toFixed(1)}s\n`);
    }
  }

  cases.sort((a, b) => b.deviation - a.deviation || a.l - b.l || a.h - b.h);
  console.log(`Total time: ${((performance.now() - started) / 1000).toFixed(1)}s`);
  console.log(`Max deviation: ${fmt(maxDeviation, 12)} at L=${worst?.l} h=${worst?.h} production=${fmt(worst?.production, 12)} reference=${fmt(worst?.reference, 12)}`);
  console.log('10 worst cases:');
  for (const entry of cases.slice(0, 10)) {
    console.log(`  L=${entry.l.toFixed(2)} h=${String(entry.h).padStart(3)} production=${fmt(entry.production, 12)} reference=${fmt(entry.reference, 12)} deviation=${fmt(entry.deviation, 12)}`);
  }
  console.log(`Global max reference chroma: ${fmt(globalRef, 12)} at L=${globalRefL} h=${globalRefH}`);
  console.log(`Global max production chroma: ${fmt(globalProd, 12)} at L=${globalProdL} h=${globalProdh}`);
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

function item2(): void {
  console.log('\n=== A2: fitChromaToGamut properties over 1M seeded random inputs ===');
  const seed = 0x5eedc0de;
  console.log(`Seed: ${seed} (0x${seed.toString(16)})`);
  const next = mulberry32(seed);
  const started = performance.now();
  let lBitMismatch = 0;
  let hBitMismatch = 0;
  let outputOutOfGamut = 0;
  let inGamutInputChanged = 0;
  let maximumViolations = 0;
  let inGamutInputs = 0;
  let outOfGamutInputs = 0;
  let fittedPositive = 0;
  const examples: string[] = [];

  for (let index = 0; index < 1_000_000; index += 1) {
    const input: OKLCH = {
      l: next(),
      c: next() * 0.5,
      h: -720 + next() * 1800,
    };
    const wasInGamut = isInGamut(input);
    if (wasInGamut) inGamutInputs += 1;
    else outOfGamutInputs += 1;

    const fitted = fitChromaToGamut(input);
    if (!Object.is(fitted.l, input.l)) {
      lBitMismatch += 1;
      if (examples.length < 5) examples.push(`L mismatch ${fmtColor(input)} -> ${fmtColor(fitted)}`);
    }
    if (!Object.is(fitted.h, input.h)) {
      hBitMismatch += 1;
      if (examples.length < 5) examples.push(`h mismatch ${fmtColor(input)} -> ${fmtColor(fitted)}`);
    }
    if (!isInGamut(fitted)) {
      outputOutOfGamut += 1;
      if (examples.length < 5) examples.push(`out-of-gamut output ${fmtColor(input)} -> ${fmtColor(fitted)}`);
    }
    if (wasInGamut && !Object.is(fitted.c, input.c)) {
      inGamutInputChanged += 1;
      if (examples.length < 5) examples.push(`in-gamut changed ${fmtColor(input)} -> ${fmtColor(fitted)}`);
    }
    if (fitted.c > 0) fittedPositive += 1;
    if (!wasInGamut && input.l > 0 && input.l < 1 && fitted.c > 0) {
      const above = { l: fitted.l, c: fitted.c + 2 * GAMUT_FIT_TOLERANCE, h: fitted.h };
      if (isInGamut(above)) {
        maximumViolations += 1;
        if (examples.length < 5) examples.push(`not maximal ${fmtColor(input)} -> ${fmtColor(fitted)}`);
      }
    }
    if ((index + 1) % 250_000 === 0) {
      process.stdout.write(`  progress ${(index + 1).toLocaleString('en-US')}/1,000,000 elapsed=${((performance.now() - started) / 1000).toFixed(1)}s\n`);
    }
  }

  console.log(`Total time: ${((performance.now() - started) / 1000).toFixed(1)}s`);
  console.log(`in-gamut inputs=${inGamutInputs.toLocaleString('en-US')} out-of-gamut inputs=${outOfGamutInputs.toLocaleString('en-US')} fitted C>0=${fittedPositive.toLocaleString('en-US')}`);
  console.log(`L bit mismatch=${lBitMismatch} h bit mismatch=${hBitMismatch} output out of gamut=${outputOutOfGamut} in-gamut changed=${inGamutInputChanged} maximum violations=${maximumViolations}`);
  for (const example of examples) console.log(`  ${example}`);
}

function item3(): void {
  console.log('\n=== A3: gamut edge table (print only) ===');
  const frozen: OKLCH = Object.freeze({ l: 0.5, c: 0.4, h: 123 });
  const rows: Array<[string, OKLCH]> = [
    ['l=0', { l: 0, c: 0.1, h: 0 }],
    ['l=1e-9', { l: 1e-9, c: 0.1, h: 0 }],
    ['l=1-1e-9', { l: 1 - 1e-9, c: 0.1, h: 0 }],
    ['l=1', { l: 1, c: 0.1, h: 0 }],
    ['h=0', { l: 0.5, c: 0.1, h: 0 }],
    ['h=360', { l: 0.5, c: 0.1, h: 360 }],
    ['h=-30', { l: 0.5, c: 0.1, h: -30 }],
    ['h=720', { l: 0.5, c: 0.1, h: 720 }],
    ['C=0', { l: 0.5, c: 0, h: 123 }],
    ['l=NaN', { l: Number.NaN, c: 0.1, h: 0 }],
    ['c=NaN', { l: 0.5, c: Number.NaN, h: 0 }],
    ['h=NaN', { l: 0.5, c: 0.1, h: Number.NaN }],
    ['l=Infinity', { l: Number.POSITIVE_INFINITY, c: 0.1, h: 0 }],
    ['c=Infinity', { l: 0.5, c: Number.POSITIVE_INFINITY, h: 0 }],
    ['h=Infinity', { l: 0.5, c: 0.1, h: Number.POSITIVE_INFINITY }],
    ['c negative', { l: 0.5, c: -0.2, h: 60 }],
    ['frozen input', frozen],
  ];
  console.log('case         isInGamut maxChromaAt         fitChromaToGamut');
  for (const [label, color] of rows) {
    const fitted = fitChromaToGamut(color);
    console.log(`${label.padEnd(13)} ${String(isInGamut(color)).padEnd(10)} ${fmt(maxChromaAt(color.l, color.h), 12).padEnd(16)} ${fmtColor(fitted)}`);
  }
  console.log(`GAMUT_EPSILON=${GAMUT_EPSILON} GAMUT_FIT_TOLERANCE=${GAMUT_FIT_TOLERANCE}`);
}

function item4(): void {
  console.log('\n=== A4: gamut performance over 1M calls each ===');
  const inputs = new Array<OKLCH>(1_000_000);
  for (let index = 0; index < inputs.length; index += 1) {
    inputs[index] = {
      l: ((index * 7919) % 10000) / 10000,
      c: ((index * 104729) % 5000) / 10000,
      h: (index * 360) % 360,
    };
  }

  const measure = (label: string, fn: (color: OKLCH) => unknown): void => {
    let sink = 0;
    for (let warmup = 0; warmup < 100_000; warmup += 1) {
      if (fn(inputs[warmup] as OKLCH)) sink += 1;
    }
    const times: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      const started = performance.now();
      for (let index = 0; index < inputs.length; index += 1) {
        if (fn(inputs[index] as OKLCH)) sink += 1;
      }
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const median = times[2] as number;
    console.log(`${label.padEnd(20)} median ${median.toFixed(1)} ms -> ${Math.round(1_000_000 / (median / 1000)).toLocaleString('en-US')} ops/sec (rounds ${times.map((value) => value.toFixed(0)).join(', ')} ms; sink=${sink})`);
  };

  measure('isInGamut', (color) => isInGamut(color));
  measure('maxChromaAt', (color) => maxChromaAt(color.l, color.h));
  measure('fitChromaToGamut', (color) => fitChromaToGamut(color));
}

item1();
item2();
item3();
item4();
