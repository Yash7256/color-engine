import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import {
  hexToOklch,
  linearToSrgb,
  oklabToLinearRgb,
  oklchToHex,
  oklchToOklab,
} from '../../src/core/color-conversion.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import type { OKLCH, ParsedHex } from '../../src/core/color-types.ts';

const HEX_BYTES = Array.from({ length: 256 }, (_, index) =>
  index.toString(16).toUpperCase().padStart(2, '0'),
);
const COUNT = 1_000_000;
const ROUNDS = 7;

const hexes = new Array<string>(COUNT);
const lchs = new Array<OKLCH>(COUNT);
const parsed = new Array<ParsedHex>(COUNT);
for (let i = 0; i < COUNT; i += 1) {
  const hex = `#${HEX_BYTES[(i * 73 + 11) & 255]}${HEX_BYTES[(i * 151 + 29) & 255]}${HEX_BYTES[(i * 211 + 47) & 255]}`;
  hexes[i] = hex;
  const converted = hexToOklch(hex);
  if (!converted.ok) throw new Error(`setup conversion failed for ${hex}`);
  lchs[i] = converted.value;
  const result = parseHex(hex);
  if (!result.ok) throw new Error(`setup parse failed for ${hex}`);
  parsed[i] = result.value;
}

function legacyByte(channel: number): string {
  return Math.round(channel * 255).toString(16).toUpperCase().padStart(2, '0');
}

/** Pre-fix conversion path, measured in the same process as the fixed path. */
function legacyOklchToHex(color: OKLCH): string {
  const srgb = linearToSrgb(oklabToLinearRgb(oklchToOklab(color)));
  return `#${legacyByte(srgb.r)}${legacyByte(srgb.g)}${legacyByte(srgb.b)}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

function report(label: string, times: number[]): number {
  const medianMs = median(times);
  const ops = Math.round(COUNT / (medianMs / 1000));
  console.log(
    `${label.padEnd(22)} median ${medianMs.toFixed(1)} ms -> ${ops.toLocaleString('en-US')} ops/sec` +
      ` (rounds: ${times.map((value) => value.toFixed(0)).join(', ')} ms)`,
  );
  return ops;
}

function measure(label: string, fn: (index: number) => number): void {
  let sink = 0;
  for (let warmup = 0; warmup < 3; warmup += 1) {
    for (let i = 0; i < COUNT; i += 1) sink += fn(i);
  }
  const times: number[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const start = performance.now();
    for (let i = 0; i < COUNT; i += 1) sink += fn(i);
    times.push(performance.now() - start);
  }
  report(label, times);
  if (sink === Number.NEGATIVE_INFINITY) console.log('unreachable');
}

/** Alternate measurement order so drifting machine load affects both paths alike. */
function measurePair(
  labelA: string,
  fnA: (index: number) => number,
  labelB: string,
  fnB: (index: number) => number,
): void {
  let sink = 0;
  for (let warmup = 0; warmup < 3; warmup += 1) {
    for (let i = 0; i < COUNT; i += 1) sink += fnA(i);
    for (let i = 0; i < COUNT; i += 1) sink += fnB(i);
  }

  const timesA: number[] = [];
  const timesB: number[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const run = (fn: (index: number) => number): number => {
      const start = performance.now();
      for (let i = 0; i < COUNT; i += 1) sink += fn(i);
      return performance.now() - start;
    };
    if (round % 2 === 0) {
      timesA.push(run(fnA));
      timesB.push(run(fnB));
    } else {
      timesB.push(run(fnB));
      timesA.push(run(fnA));
    }
  }
  const opsA = report(labelA, timesA);
  const opsB = report(labelB, timesB);
  console.log(
    `fixed/legacy ratio: ${((opsA / opsB) * 100).toFixed(1)}% ` +
      `(regression ${((1 - opsA / opsB) * 100).toFixed(1)}%)`,
  );
  if (sink === Number.NEGATIVE_INFINITY) console.log('unreachable');
}

measure('hexToOklch', (i) => {
  const result = hexToOklch(hexes[i] as string);
  return result.ok ? result.value.l : 0;
});
measurePair(
  'oklchToHex (fixed)',
  (i) => oklchToHex(lchs[i] as OKLCH).length,
  'oklchToHex (legacy)',
  (i) => legacyOklchToHex(lchs[i] as OKLCH).length,
);
measure('analyzePrimary', (i) => analyzePrimary(parsed[i] as ParsedHex).oklch.l);
