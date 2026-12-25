/**
 * Stage 6 audit: end-to-end generateAdaptiveHarmony timing.
 *
 * 100,000 seeded random HEX colors (p50/p95/p99 per call, budget p99 < 0.25 ms)
 * plus a 10,000-call loop throughput measure.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage6-perf.ts
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateAdaptiveHarmony } from '../../src/index';
import { hexByte, mulberry32 } from './audit-stage5-lib';

const COUNT = 100_000;
const LOOP = 10_000;
const SEED = 0x51a6e6e6;
const rng = mulberry32(SEED);

function nextHex(): string {
  return `#${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}`;
}

function quantile(sorted: Float64Array, p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] as number;
}

const durations = new Float64Array(COUNT);
const start = performance.now();
for (let i = 0; i < COUNT; i += 1) {
  const hex = nextHex();
  const t0 = performance.now();
  generateAdaptiveHarmony({ primary: hex });
  durations[i] = performance.now() - t0;
}
const elapsed = performance.now() - start;
const sorted = Float64Array.from(durations).sort();

const loopHex = '#6750A4';
const loopStart = performance.now();
for (let i = 0; i < LOOP; i += 1) {
  generateAdaptiveHarmony({ primary: loopHex });
}
const loopElapsed = performance.now() - loopStart;

const p50 = quantile(sorted, 0.5);
const p95 = quantile(sorted, 0.95);
const p99 = quantile(sorted, 0.99);

const lines = [
  '=== Stage 6 audit: end-to-end generateAdaptiveHarmony performance ===',
  `Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED})`,
  `100,000 random HEX colors: mean ${(elapsed / COUNT).toFixed(6)} ms, ` +
    `p50 ${p50.toFixed(6)} ms, p95 ${p95.toFixed(6)} ms, p99 ${p99.toFixed(6)} ms, ` +
    `max ${(sorted[COUNT - 1] as number).toFixed(6)} ms, ${(COUNT / (elapsed / 1000)).toFixed(1)} calls/s`,
  `p99 budget (< 0.25 ms): ${p99 < 0.25 ? 'PASS' : 'FAIL'}`,
  `10,000-call loop (${loopHex}): total ${loopElapsed.toFixed(2)} ms, ` +
    `${(loopElapsed / LOOP).toFixed(6)} ms/call, ${(LOOP / (loopElapsed / 1000)).toFixed(1)} calls/s`,
  '',
];

const report = lines.join('\n');
writeFileSync(resolve(process.cwd(), 'scripts/audit/audit-stage6-perf-report.txt'), report, 'utf8');
console.log(report.trim());
if (p99 >= 0.25) {
  process.exitCode = 1;
}
