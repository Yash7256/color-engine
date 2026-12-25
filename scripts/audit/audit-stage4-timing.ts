import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import { generateShades } from '../../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { validateScale } from '../../src/adaptive-harmony/validate-scale.ts';
import { parseHex } from '../../src/core/color-parser.ts';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function hexByte(v: number): string {
  return v.toString(16).toUpperCase().padStart(2, '0');
}

const COUNT = 20_000;
const next = mulberry32(0x5eedc0de);
const hexes: string[] = [];
for (let i = 0; i < COUNT; i += 1) {
  hexes.push('#' + hexByte(Math.floor(next() * 256)) + hexByte(Math.floor(next() * 256)) + hexByte(Math.floor(next() * 256)));
}

const parsedList = hexes.map((hex) => {
  const result = parseHex(hex);
  if (!result.ok) throw new Error(`Invalid hex ${hex}`);
  return result.value;
});
const analyses = parsedList.map((p) => analyzePrimary(p));
const slots = analyses.map((a) => getShadePosition(a.oklch.l));

// Warmup
for (let i = 0; i < 2_000; i += 1) generateShades(parsedList[i]!, analyses[i]!, slots[i]!);

const scaleTimes: number[] = [];
const fullTimes: number[] = [];
let sink = 0;
for (let i = 0; i < COUNT; i += 1) {
  const t0 = performance.now();
  const scale = generateShades(parsedList[i]!, analyses[i]!, slots[i]!);
  scaleTimes.push(performance.now() - t0);
  const t1 = performance.now();
  const validation = validateScale(scale, parsedList[i]!, analyses[i]!, slots[i]!);
  sink += validation.ok ? 1 : 0;
  fullTimes.push(performance.now() - t1);
}

function report(label: string, values: number[]): void {
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] as number;
  console.log(
    `${label} (n=${sorted.length.toLocaleString('en-US')}): ` +
      `p50=${q(0.5).toFixed(4)} ms  p95=${q(0.95).toFixed(4)} ms  ` +
      `p99=${q(0.99).toFixed(4)} ms  max=${q(1).toFixed(4)} ms`,
  );
}

console.log('=== Stage 4 final per-scale timing (seeded 20,000 random primaries, seed 0x5EEDC0DE) ===');
report('generateShades', scaleTimes);
report('validateScale', fullTimes);
if (sink < 0) console.log('unreachable');
