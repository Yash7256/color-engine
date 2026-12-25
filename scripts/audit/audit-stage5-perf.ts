/**
 * Stage 5 audit item 5: validateScale and full-pipeline performance.
 * Report only: never modifies src/.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-perf.ts
 */

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import { SHADES } from '../../src/adaptive-harmony/constants.ts';
import type { Shade } from '../../src/adaptive-harmony/constants.ts';
import { generateShades } from '../../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { validateScale } from '../../src/adaptive-harmony/validate-scale.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import { hexByte, mulberry32 } from './audit-stage5-lib.ts';

const COUNT = 1_000_000;
const PIPELINE_COUNT = 200_000;
const CHUNK = 4096;
const SEED = 0x5eeda5d5;
const rng = mulberry32(SEED);

interface Prepared {
  parsed: ReturnType<typeof parseHex> & { ok: true; value: import('../../src/core/color-types.ts').ParsedHex };
  analysis: ReturnType<typeof analyzePrimary>;
  slot: Shade;
  scale: ReturnType<typeof generateShades>;
}

function prepare(hex: string): Prepared | undefined {
  const parsed = parseHex(hex);
  if (!parsed.ok) return undefined;
  const analysis = analyzePrimary(parsed.value);
  const slot = getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed.value, analysis, slot);
  return { parsed: parsed as Prepared['parsed'], analysis, slot, scale };
}

function nextHex(): string {
  return `#${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}`;
}

function quantile(sorted: Float64Array, p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] as number;
}

console.log('=== Stage 5 audit item 5: performance ===');
console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED}); ${COUNT.toLocaleString('en-US')} distinct valid scales.`);

const durations = new Float64Array(COUNT);
const startMs = performance.now();
let done = 0;
let errors = 0;
while (done < COUNT) {
  const batchSize = Math.min(CHUNK, COUNT - done);
  const batch: Prepared[] = [];
  while (batch.length < batchSize) {
    const c = prepare(nextHex());
    if (c) batch.push(c);
  }
  // Untimed generation above; time only validateScale over distinct prebuilt scales.
  const batchStart = performance.now();
  for (const c of batch) {
    const t0 = performance.now();
    const r = validateScale(c.scale, c.parsed.value, c.analysis, c.slot);
    durations[done] = performance.now() - t0;
    if (!r.ok) errors += 1;
    done += 1;
  }
  const batchEnd = performance.now();
  if (done % 200_000 < CHUNK || done === COUNT) {
    console.log(
      `  validateScale progress ${done.toLocaleString('en-US')}/${COUNT.toLocaleString('en-US')} ` +
        `elapsed=${((performance.now() - startMs) / 1000).toFixed(1)}s ` +
        `batchRate=${(batchSize / ((batchEnd - batchStart) / 1000)).toFixed(0)} ops/s`,
    );
  }
}
const totalMs = performance.now() - startMs;
const sorted = Float64Array.from(durations).sort();
console.log('\nvalidateScale (1,000,000 distinct valid scales, generation excluded):');
console.log(`  ops/sec (wall, includes per-call timer overhead): ${(COUNT / (totalMs / 1000)).toFixed(1)}`);
console.log(`  mean per call: ${(totalMs / COUNT).toFixed(6)} ms`);
console.log(`  p50: ${quantile(sorted, 0.5).toFixed(6)} ms`);
console.log(`  p95: ${quantile(sorted, 0.95).toFixed(6)} ms`);
console.log(`  p99: ${quantile(sorted, 0.99).toFixed(6)} ms`);
console.log(`  max: ${(sorted[COUNT - 1] as number).toFixed(6)} ms`);
console.log(`  validation errors: ${errors}`);

// Full pipeline: parseHex -> analyzePrimary -> getShadePosition -> generateShades -> validateScale.
const pipelineDurations = new Float64Array(PIPELINE_COUNT);
const pipelineStart = performance.now();
let pipelineErrors = 0;
for (let i = 0; i < PIPELINE_COUNT; i += 1) {
  const t0 = performance.now();
  const parsed = parseHex(nextHex());
  if (!parsed.ok) continue;
  const analysis = analyzePrimary(parsed.value);
  const slot = getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed.value, analysis, slot);
  const result = validateScale(scale, parsed.value, analysis, slot);
  pipelineDurations[i] = performance.now() - t0;
  if (!result.ok) pipelineErrors += 1;
  if ((i + 1) % 50_000 === 0) {
    console.log(
      `  pipeline progress ${(i + 1).toLocaleString('en-US')}/${PIPELINE_COUNT.toLocaleString('en-US')} ` +
        `elapsed=${((performance.now() - pipelineStart) / 1000).toFixed(1)}s`,
    );
  }
}
const pipelineSorted = Float64Array.from(pipelineDurations).sort();
const pipelineTotalMs = performance.now() - pipelineStart;
console.log(`\nFull pipeline parse-to-validate (${PIPELINE_COUNT.toLocaleString('en-US')} distinct valid scales):`);
console.log(`  ops/sec: ${(PIPELINE_COUNT / (pipelineTotalMs / 1000)).toFixed(1)}`);
console.log(`  mean per scale: ${(pipelineTotalMs / PIPELINE_COUNT).toFixed(6)} ms`);
console.log(`  p50: ${quantile(pipelineSorted, 0.5).toFixed(6)} ms`);
console.log(`  p95: ${quantile(pipelineSorted, 0.95).toFixed(6)} ms`);
console.log(`  p99: ${quantile(pipelineSorted, 0.99).toFixed(6)} ms`);
console.log(`  max: ${(pipelineSorted[PIPELINE_COUNT - 1] as number).toFixed(6)} ms`);
console.log(`  validation errors: ${pipelineErrors}`);
console.log(`  shades per scale: ${SHADES.length}`);
console.log(`\nTotal time: ${((performance.now() - startMs) / 1000).toFixed(2)}s`);
