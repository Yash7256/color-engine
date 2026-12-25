import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import type { PrimaryAnalysis } from '../../src/adaptive-harmony/analyze-primary.ts';
import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment.ts';
import {
  ANCHOR_LIGHTNESS,
  DARK_CHROMA_TRUST_HI,
  DARK_CHROMA_TRUST_LO,
  HEX_ROUNDTRIP_TOLERANCE,
  SHADES,
} from '../../src/adaptive-harmony/constants.ts';
import type { Shade } from '../../src/adaptive-harmony/constants.ts';
import { generateShades } from '../../src/adaptive-harmony/shade-generation.ts';
import type { ShadeScale } from '../../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { validateScale } from '../../src/adaptive-harmony/validate-scale.ts';
import { hexToOklch } from '../../src/core/color-conversion.ts';
import { normalizeHue, oklabDistance } from '../../src/core/color-math.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import type { OKLCH, ParsedHex } from '../../src/core/color-types.ts';

function darkChromaTrust(primaryL: number): number {
  const t = Math.min(1, Math.max(0, (primaryL - DARK_CHROMA_TRUST_LO) / (DARK_CHROMA_TRUST_HI - DARK_CHROMA_TRUST_LO)));
  return t * t * (3 - 2 * t);
}

interface StatsAccumulator {
  count: number;
  min: number;
  max: number;
  sum: number;
  samples: number[];
}

interface WorstCase {
  value: number;
  hex: string;
  slot: Shade;
  shade: Shade;
}

interface FixtureScale {
  hex: string;
  oklch: OKLCH;
}

interface FixtureEntry {
  primary: string;
  slot: Shade;
  isAchromatic: boolean;
  primaryOklch: OKLCH;
  validation: { ok: boolean; errorCodes: string[]; warningCodes: string[] };
  scale: Record<string, FixtureScale>;
}

const args = process.argv.slice(2);
const stepArgIndex = args.indexOf('--step');
const STEP = stepArgIndex >= 0 ? Number(args[stepArgIndex + 1]) : 2;
if (!Number.isInteger(STEP) || STEP < 1 || STEP > 255) {
  throw new Error(`Invalid --step value: ${args[stepArgIndex + 1]}`);
}

const HEX_BYTES = Array.from({ length: 256 }, (_, index) =>
  index.toString(16).toUpperCase().padStart(2, '0'),
);
const CHANNEL_VALUES = Array.from(
  { length: Math.floor(255 / STEP) + 1 },
  (_, index) => index * STEP,
);
const TOTAL = CHANNEL_VALUES.length ** 3;
const CHUNK_SIZE = 4096;
const SAMPLE_EVERY = 64;
const PROGRESS_EVERY = Math.max(1, Math.floor(TOTAL / 16));
const HEX_RE = /^#[0-9A-F]{6}$/;

const TAILWIND_500 = [
  '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#84CC16', '#22C55E', '#10B981',
  '#14B8A6', '#06B6D4', '#0EA5E9', '#3B82F6', '#6366F1', '#8B5CF6', '#A855F7',
  '#D946EF', '#EC4899', '#F43F5E', '#64748B', '#6B7280', '#71717A', '#737373',
  '#78716C',
] as const;
const BRAND = [
  '#6750A4', '#635BFF', '#1DB954', '#1877F2', '#4285F4',
  '#FF0000', '#00FF00', '#0000FF', '#FFFF00',
] as const;
const GROUP_COLORS = [...TAILWIND_500, ...BRAND] as const;

interface ClipBucket {
  count: number;
  fittedRatios: number[];
  minFittedRatio: number;
}

function newClipBuckets(): Map<Shade, ClipBucket> {
  return new Map<Shade, ClipBucket>(
    SHADES.map((shade) => [shade, { count: 0, fittedRatios: [], minFittedRatio: 1 }]),
  );
}

const failures = new Map<string, number>();
const failureExamples = new Map<string, string>();
const errorCounts = new Map<string, number>();
const warningCounts = new Map<string, number>();
const slotCounts = new Map<Shade, number>(SHADES.map((shade) => [shade, 0]));
const clippedBySlot = new Map<Shade, number>(SHADES.map((shade) => [shade, 0]));
const clippedByShade = new Map<Shade, number>(SHADES.map((shade) => [shade, 0]));
const CLIP_HISTOGRAM_BINS = 1_000_000;
const clippedFittedRatioHistogramByShade = new Map<Shade, Uint32Array>(
  SHADES.map((shade) => [shade, new Uint32Array(CLIP_HISTOGRAM_BINS)]),
);
const clippedMinRatioByShade = new Map<Shade, number>(SHADES.map((shade) => [shade, 1]));
const clipBucketCounts = new Map<string, number>([
  ['<1%', 0],
  ['1-5%', 0],
  ['5-25%', 0],
  ['>=25%', 0],
]);
const chunkPerColorTimes: number[] = [];
const generateTimes: number[] = [];
const validateTimes: number[] = [];
const fixtures: FixtureEntry[] = [];
const edgeSlotLines: string[] = [];
const immutabilityLines: string[] = [];

function accumulator(): StatsAccumulator {
  return { count: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, sum: 0, samples: [] };
}

const clipMagnitude = accumulator();
const clipRatio = accumulator();
const check7 = accumulator();
const hueDrift = accumulator();
const minStep = accumulator();
const stepRatio = accumulator();
const normalizedRatio = accumulator();

let worstCheck7: WorstCase | undefined;
let worstClip: WorstCase | undefined;
let worstHueDrift: WorstCase | undefined;
let elapsedMs = 0;

function addStat(stats: StatsAccumulator, value: number, sampled: boolean): void {
  stats.count += 1;
  stats.sum += value;
  if (value < stats.min) stats.min = value;
  if (value > stats.max) stats.max = value;
  if (sampled && stats.samples.length < 500_000) stats.samples.push(value);
}

function quantile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index] as number;
}

function quantileFromHistogram(histogram: Uint32Array, fraction: number): number {
  let total = 0;
  for (const count of histogram) total += count;
  if (total === 0) return Number.NaN;
  const target = Math.ceil(fraction * total);
  let cumulative = 0;
  for (let index = 0; index < histogram.length; index += 1) {
    cumulative += histogram[index] as number;
    if (cumulative >= target) return (index + 1) / CLIP_HISTOGRAM_BINS;
  }
  return 1;
}

function printQuantiles(label: string, values: number[], unit: string): void {
  const sorted = [...values].sort((a, b) => a - b);
  console.log(
    `${label} (n=${sorted.length.toLocaleString('en-US')}): ` +
      `p50=${quantile(sorted, 0.5).toFixed(2)}${unit} ` +
      `p90=${quantile(sorted, 0.9).toFixed(2)}${unit} ` +
      `p95=${quantile(sorted, 0.95).toFixed(2)}${unit} ` +
      `p99=${quantile(sorted, 0.99).toFixed(2)}${unit} ` +
      `max=${quantile(sorted, 1).toFixed(2)}${unit}`,
  );
}

function printStat(label: string, stats: StatsAccumulator, digits = 6): void {
  if (stats.count === 0) {
    console.log(`${label}: no samples`);
    return;
  }
  const sorted = [...stats.samples].sort((a, b) => a - b);
  const mean = stats.sum / stats.count;
  console.log(
    `${label}: min=${stats.min.toFixed(digits)} mean=${mean.toFixed(digits)} ` +
      `p50=${quantile(sorted, 0.5).toFixed(digits)} p95=${quantile(sorted, 0.95).toFixed(digits)} ` +
      `max=${stats.max.toFixed(digits)} (n=${stats.count.toLocaleString('en-US')})`,
  );
}

function groupClipBuckets(): Map<Shade, ClipBucket> {
  const buckets = newClipBuckets();
  for (const hex of GROUP_COLORS) {
    const parsedResult = parseHex(hex);
    if (!parsedResult.ok) continue;
    const parsed = parsedResult.value;
    const analysis = analyzePrimary(parsed);
    const slot = getShadePosition(analysis.oklch.l);
    const scale = generateShades(parsed, analysis, slot);
    for (const shade of SHADES) {
      if (shade === slot) continue;
      const intended = adjustChroma(analysis.oklch.c * darkChromaTrust(analysis.oklch.l), slot, shade, analysis.isAchromatic);
      const fitted = scale[shade].oklch.c;
      if (fitted < intended - 1e-12) {
        const ratio = intended > 0 ? fitted / intended : 1;
        const bucket = buckets.get(shade) as ClipBucket;
        bucket.count += 1;
        bucket.fittedRatios.push(ratio);
        bucket.minFittedRatio = Math.min(bucket.minFittedRatio, ratio);
      }
    }
  }
  return buckets;
}

function groupSlotCounts(): Map<Shade, number> {
  const counts = new Map<Shade, number>(SHADES.map((shade) => [shade, 0]));
  for (const hex of GROUP_COLORS) {
    const parsedResult = parseHex(hex);
    if (!parsedResult.ok) continue;
    const slot = getShadePosition(analyzePrimary(parsedResult.value).oklch.l);
    counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }
  return counts;
}

function printPerShadeClippingTable(): void {
  console.log('\n=== C3b: per-shade clipping table (fitted/intended over clipped scales) ===');
  const group = groupClipBuckets();
  const groupSlots = groupSlotCounts();
  console.log(
    'shade | cube clip share | cube median | cube min | group clip share | group median | group min',
  );
  console.log(
    '      | clipped / outputs-at-shade (scales where shade is not slot) | whole-cube histogram | exact | clipped / outputs-at-shade | exact | exact',
  );
  for (const shade of SHADES) {
    const cubeCount = clippedByShade.get(shade) ?? 0;
    const cubeOutputsAtShade = TOTAL - (slotCounts.get(shade) ?? 0);
    const cubeMedian = quantileFromHistogram(
      clippedFittedRatioHistogramByShade.get(shade) as Uint32Array,
      0.5,
    );
    const cubeMin = clippedMinRatioByShade.get(shade) ?? 1;
    const bucket = group.get(shade) as ClipBucket;
    const groupSamples = [...bucket.fittedRatios].sort((a, b) => a - b);
    const groupMedian = quantile(groupSamples, 0.5);
    const groupMin = bucket.minFittedRatio;
    const groupOutputsAtShade = GROUP_COLORS.length - (groupSlots.get(shade) ?? 0);
    console.log(
      `${String(shade).padStart(5)} | ${(cubeCount / cubeOutputsAtShade).toFixed(6)} (${cubeCount}/${cubeOutputsAtShade}) | ` +
        `${cubeMedian.toFixed(6)} | ${cubeMin.toFixed(6)} | ` +
        `${(bucket.count / groupOutputsAtShade).toFixed(6)} (${bucket.count}/${groupOutputsAtShade}) | ` +
        `${groupMedian.toFixed(6)} | ${groupMin.toFixed(6)}`,
    );
  }
}

function recordFailure(code: string, detail: string): void {
  failures.set(code, (failures.get(code) ?? 0) + 1);
  if (!failureExamples.has(code)) failureExamples.set(code, detail);
}

function fmt(value: number, digits = 6): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function fmtOklch(color: OKLCH): string {
  return `{l:${fmt(color.l, 9)}, c:${fmt(color.c, 9)}, h:${fmt(color.h, 3)}}`;
}

function hueDistance(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

function makeFixture(
  hex: string,
  parsed: ParsedHex,
  analysis: PrimaryAnalysis,
  slot: Shade,
  scale: ShadeScale,
  validation: ReturnType<typeof validateScale>,
): FixtureEntry {
  const fixtureScale: Record<string, FixtureScale> = {};
  for (const shade of SHADES) {
    fixtureScale[String(shade)] = { hex: scale[shade].hex, oklch: scale[shade].oklch };
  }
  return {
    primary: hex,
    slot,
    isAchromatic: analysis.isAchromatic,
    primaryOklch: analysis.oklch,
    validation: {
      ok: validation.ok,
      errorCodes: validation.errors.map((entry) => entry.code),
      warningCodes: validation.warnings.map((entry) => entry.code),
    },
    scale: fixtureScale,
  };
}

function buildFixture(hex: string): FixtureEntry {
  const parsedResult = parseHex(hex);
  if (!parsedResult.ok) throw new Error(`Fixture parse failed: ${hex}`);
  const parsed = parsedResult.value;
  const analysis = analyzePrimary(parsed);
  const slot = getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed, analysis, slot);
  const validation = validateScale(scale, parsed, analysis, slot);
  return makeFixture(hex, parsed, analysis, slot, scale, validation);
}

function edgeSlots(): void {
  console.log('\n=== C4: explicit edge slots and representative fixtures ===');
  const cases: Array<[string, Shade]> = [
    ['#FFFFFF', 50],
    ['#F4EEFF', 50],
    ['#1A1025', 950],
    ['#000000', 950],
    ['#6750A4', 700],
    ['#808080', 600],
  ];

  for (const [hex, expectedSlot] of cases) {
    const parsedResult = parseHex(hex);
    if (!parsedResult.ok) {
      recordFailure('EDGE_PARSE', `${hex}: ${parsedResult.error.code}`);
      continue;
    }
    const parsed = parsedResult.value;
    const analysis = analyzePrimary(parsed);
    const slot = getShadePosition(analysis.oklch.l);
    if (slot !== expectedSlot) {
      recordFailure('EDGE_SLOT', `${hex}: actual=${slot} expected=${expectedSlot}`);
    }
    const scale = generateShades(parsed, analysis, slot);
    const validation = validateScale(scale, parsed, analysis, slot);
    if (!validation.ok) {
      recordFailure(
        'EDGE_VALIDATION',
        `${hex}: ${validation.errors.map((entry) => entry.code).join(',')}`,
      );
    }
    const line =
      `${hex} slot=${String(slot).padStart(3)} expected=${String(expectedSlot).padStart(3)} ` +
      `ok=${validation.ok} hexes=${SHADES.map((shade) => scale[shade].hex).join(',')}`;
    edgeSlotLines.push(line);
    console.log(`  ${line}`);
    fixtures.push(makeFixture(hex, parsed, analysis, slot, scale, validation));
  }
}

function deepFreezeValue(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  for (const nested of Object.values(value as Record<string, unknown>)) {
    deepFreezeValue(nested);
  }
  Object.freeze(value);
}

function immutability(): void {
  console.log('\n=== C5: input immutability, determinism, and frozen-scale validation ===');
  for (const hex of ['#6750A4', '#FFFFFF', '#000000', '#F0F7F2']) {
    const parsedResult = parseHex(hex);
    if (!parsedResult.ok) continue;
    const parsed = parsedResult.value;
    deepFreezeValue(parsed);
    const analysis = analyzePrimary(parsed);
    deepFreezeValue(analysis);
    const snapshot = JSON.stringify({ parsed, analysis });
    const slot = getShadePosition(analysis.oklch.l);
    const first = generateShades(parsed, analysis, slot);
    const second = generateShades(parsed, analysis, slot);
    if (JSON.stringify(first) !== JSON.stringify(second)) {
      recordFailure('NONDETERMINISTIC', hex);
    }
    if (JSON.stringify({ parsed, analysis }) !== snapshot) {
      recordFailure('INPUT_MUTATED', hex);
    }
    if (!Object.is(first[slot].oklch.l, analysis.oklch.l) || !Object.is(first[slot].oklch.c, analysis.oklch.c) || !Object.is(first[slot].oklch.h, analysis.oklch.h)) {
      recordFailure('ANCHOR_VALUE', hex);
    }
    if (first[slot].oklch === analysis.oklch) {
      recordFailure('ANCHOR_SHARED', hex);
    }
    if (!Object.isFrozen(first) || SHADES.some((shade) => !Object.isFrozen(first[shade]) || !Object.isFrozen(first[shade].oklch))) {
      recordFailure('SCALE_NOT_FROZEN', hex);
    }
    const other = SHADES.find((shade) => shade !== slot) as Shade;
    let mutationThrew = false;
    try {
      (first[other].oklch as { c: number }).c = first[other].oklch.c + 0.01;
    } catch {
      mutationThrew = true;
    }
    if (!mutationThrew || second[other].oklch.c !== first[other].oklch.c) {
      recordFailure('SHARED_STATE', `${hex} shade=${other}`);
    }

    deepFreezeValue(first);
    let validationThrew = false;
    try {
      validateScale(first, parsed, analysis, slot);
    } catch {
      validationThrew = true;
    }
    if (validationThrew) recordFailure('FROZEN_VALIDATION_THROW', hex);

    const line =
      `${hex} deterministic=${JSON.stringify(first) === JSON.stringify(second)} ` +
      `inputsUnchanged=${JSON.stringify({ parsed, analysis }) === snapshot} ` +
      `anchorCopied=${first[slot].oklch !== analysis.oklch} ` +
      `independentOutputs=${mutationThrew} frozenValidation=${!validationThrew}`;
    immutabilityLines.push(line);
    console.log(`  ${line}`);
  }
}

function writeFixtures(): void {
  const payload = {
    sweep: {
      step: STEP,
      totalColors: TOTAL,
      elapsedMs: Number(elapsedMs.toFixed(1)),
      failureCounts: Object.fromEntries([...failures].sort(([a], [b]) => a.localeCompare(b))),
      slotHistogram: Object.fromEntries([...slotCounts].sort(([a], [b]) => a - b)),
      clipping: {
        events: clipMagnitude.count,
        maxMagnitude: clipMagnitude.max,
        maxRatio: clipRatio.max,
      },
      edgeSlotLines,
      immutabilityLines,
    },
    fixtures,
  };
  writeFileSync(new URL('../../tests/acceptance/stage4-fixtures.json', import.meta.url), `${JSON.stringify(payload, null, 2)}\n`);
  console.log('\nFixtures written to tests/acceptance/stage4-fixtures.json');
}

console.log(`=== C1: shade-generation pipeline sweep (step=${STEP}, colors=${TOTAL.toLocaleString('en-US')}) ===`);
const started = performance.now();
let colorIndex = 0;
let chunkStart = performance.now();
let chunkColors = 0;

for (const rValue of CHANNEL_VALUES) {
  const rh = HEX_BYTES[rValue] as string;
  for (const gValue of CHANNEL_VALUES) {
    const gh = HEX_BYTES[gValue] as string;
    for (const bValue of CHANNEL_VALUES) {
      const bh = HEX_BYTES[bValue] as string;
      const hex = `#${rh}${gh}${bh}`;
      colorIndex += 1;
      const sampled = colorIndex % SAMPLE_EVERY === 0;

      const parsedResult = parseHex(hex);
      if (!parsedResult.ok) {
        recordFailure('PRIMARY_PARSE', `${hex}: ${parsedResult.error.code}`);
        continue;
      }
      const parsed = parsedResult.value;
      const analysis = analyzePrimary(parsed);
      const slot = getShadePosition(analysis.oklch.l);
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);

      const genStart = sampled ? performance.now() : 0;
      const scale = generateShades(parsed, analysis, slot);
      if (sampled) generateTimes.push(performance.now() - genStart);

      const keys = Object.keys(scale);
      if (keys.length !== SHADES.length || !SHADES.every((shade) => Object.prototype.hasOwnProperty.call(scale, String(shade)))) {
        recordFailure('STRUCTURE', hex);
        continue;
      }

      if (scale[slot].hex !== parsed.normalized) recordFailure('ANCHOR_HEX', hex);
      if (
        !Object.is(scale[slot].oklch.l, analysis.oklch.l) ||
        !Object.is(scale[slot].oklch.c, analysis.oklch.c) ||
        !Object.is(scale[slot].oklch.h, analysis.oklch.h)
      ) {
        recordFailure('ANCHOR_VALUE', hex);
      }
      if (scale[slot].oklch === analysis.oklch) recordFailure('ANCHOR_SHARED', hex);
      if (getShadePosition(scale[slot].oklch.l) !== slot) recordFailure('ANCHOR_SLOT', hex);

      let previousIntendedL = Number.POSITIVE_INFINITY;
      let previousHexL = Number.POSITIVE_INFINITY;
      const seenHex = new Map<string, Shade>();
      let scaleError = '';

      for (const shade of SHADES) {
        const entry = scale[shade];
        if (!HEX_RE.test(entry.hex)) {
          recordFailure('HEX_FORMAT', `${hex} shade=${shade} value=${entry.hex}`);
        }
        if (
          !Number.isFinite(entry.oklch.l) ||
          !Number.isFinite(entry.oklch.c) ||
          !Number.isFinite(entry.oklch.h) ||
          entry.oklch.c < 0
        ) {
          recordFailure('OKLCH_DOMAIN', `${hex} shade=${shade} ${fmtOklch(entry.oklch)}`);
        }
        if (!(entry.oklch.l < previousIntendedL)) {
          recordFailure('INTENDED_L_ORDER', `${hex} shade=${shade} L=${fmt(entry.oklch.l, 12)}`);
        }
        previousIntendedL = entry.oklch.l;

        if (shade !== slot && entry.oklch.h !== analysis.oklch.h) {
          recordFailure('HUE_CHANGED', `${hex} shade=${shade} h=${fmt(entry.oklch.h, 9)}`);
        }

        const duplicate = seenHex.get(entry.hex.toUpperCase());
        if (duplicate !== undefined) {
          recordFailure('DUPLICATE_HEX', `${hex} shade=${shade} duplicate=${entry.hex}`);
        } else {
          seenHex.set(entry.hex.toUpperCase(), shade);
        }

        const fromHexResult = hexToOklch(entry.hex);
        if (!fromHexResult.ok) {
          recordFailure('OUTPUT_HEX_PARSE', `${hex} shade=${shade} value=${entry.hex}`);
        } else {
          if (!(fromHexResult.value.l < previousHexL)) {
            recordFailure('HEX_L_ORDER', `${hex} shade=${shade} L=${fmt(fromHexResult.value.l, 12)}`);
          }
          previousHexL = fromHexResult.value.l;
          const distance = oklabDistance(entry.oklch, fromHexResult.value);
          addStat(check7, distance, sampled);
          if (distance > worstCheck7Value()) {
            worstCheck7 = { value: distance, hex, slot, shade };
          }
          if (distance > HEX_ROUNDTRIP_TOLERANCE) {
            if (scaleError === '') scaleError = `check7=${fmt(distance, 9)}`;
          }
        }

        if (shade !== slot) {
          const intendedC = adjustChroma(
            analysis.oklch.c * darkChromaTrust(analysis.oklch.l),
            slot,
            shade,
            analysis.isAchromatic,
          );
          const finalC = entry.oklch.c;
          if (finalC < intendedC - 1e-12) {
            const magnitude = intendedC - finalC;
            const ratio = intendedC > 0 ? magnitude / intendedC : 0;
            clipMagnitude.count += 1;
            clipMagnitude.sum += magnitude;
            if (magnitude < clipMagnitude.min) clipMagnitude.min = magnitude;
            if (magnitude > clipMagnitude.max) clipMagnitude.max = magnitude;
            clipRatio.count += 1;
            clipRatio.sum += ratio;
            if (ratio < clipRatio.min) clipRatio.min = ratio;
            if (ratio > clipRatio.max) clipRatio.max = ratio;
            if (sampled) {
              clipMagnitude.samples.push(magnitude);
              clipRatio.samples.push(ratio);
            }
            clippedBySlot.set(slot, (clippedBySlot.get(slot) ?? 0) + 1);
            clippedByShade.set(shade, (clippedByShade.get(shade) ?? 0) + 1);
            const fittedRatio = intendedC > 0 ? finalC / intendedC : 1;
            if (fittedRatio < (clippedMinRatioByShade.get(shade) ?? 1)) {
              clippedMinRatioByShade.set(shade, fittedRatio);
            }
            const bin = Math.min(
              CLIP_HISTOGRAM_BINS - 1,
              Math.max(0, Math.floor(fittedRatio * CLIP_HISTOGRAM_BINS)),
            );
            const histogram = clippedFittedRatioHistogramByShade.get(shade) as Uint32Array;
            histogram[bin] = (histogram[bin] as number) + 1;
            const bucket =
              ratio < 0.01 ? '<1%' : ratio < 0.05 ? '1-5%' : ratio < 0.25 ? '5-25%' : '>=25%';
            clipBucketCounts.set(bucket, (clipBucketCounts.get(bucket) ?? 0) + 1);
            if (worstClip === undefined || ratio > worstClip.value) {
              worstClip = { value: ratio, hex, slot, shade };
            }
          } else if (finalC > intendedC + 1e-12) {
            recordFailure('CHROMA_INCREASED', `${hex} shade=${shade} final=${fmt(finalC, 12)} intended=${fmt(intendedC, 12)}`);
          }
        }

        if (
          shade !== slot &&
          entry.oklch.c >= 0.03 &&
          !analysis.isAchromatic
        ) {
          const drift = hueDistance(entry.oklch.h, analysis.oklch.h);
          addStat(hueDrift, drift, sampled);
          if (worstHueDrift === undefined || drift > worstHueDrift.value) {
            worstHueDrift = { value: drift, hex, slot, shade };
          }
        }
      }

      const normalizedSteps: number[] = [];
      for (let index = 1; index < SHADES.length; index += 1) {
        const prev = SHADES[index - 1] as Shade;
        const curr = SHADES[index] as Shade;
        const anchorStep = ANCHOR_LIGHTNESS[prev] - ANCHOR_LIGHTNESS[curr];
        normalizedSteps.push(
          oklabDistance(scale[prev].oklch, scale[curr].oklch) / anchorStep,
        );
      }
      const positive = normalizedSteps.filter((value) => value > 0);
      if (positive.length > 0) {
        addStat(normalizedRatio, Math.max(...positive) / Math.min(...positive), sampled);
      }

      const validateStart = sampled ? performance.now() : 0;
      const validation = validateScale(scale, parsed, analysis, slot);
      if (sampled) validateTimes.push(performance.now() - validateStart);
      if (!validation.ok) {
        recordFailure('VALIDATION_ERROR', `${hex} ${scaleError || validation.errors.map((entry) => entry.code).join(',')}`);
      }
      for (const issue of validation.errors) {
        errorCounts.set(issue.code, (errorCounts.get(issue.code) ?? 0) + 1);
      }
      for (const issue of validation.warnings) {
        warningCounts.set(issue.code, (warningCounts.get(issue.code) ?? 0) + 1);
        if (issue.code === 'MIN_LIGHTNESS_STEP' && typeof issue.value === 'number') {
          addStat(minStep, issue.value, sampled);
        }
        if (issue.code === 'STEP_RATIO' && typeof issue.value === 'number') {
          addStat(stepRatio, issue.value, sampled);
        }
      }

      chunkColors += 1;
      if (chunkColors === CHUNK_SIZE) {
        const elapsed = performance.now() - chunkStart;
        chunkPerColorTimes.push(elapsed / CHUNK_SIZE);
        chunkStart = performance.now();
        chunkColors = 0;
      }

      if (colorIndex % PROGRESS_EVERY === 0 || colorIndex === TOTAL) {
        const percent = ((colorIndex / TOTAL) * 100).toFixed(1);
        process.stdout.write(
          `  progress ${colorIndex.toLocaleString('en-US')}/${TOTAL.toLocaleString('en-US')} (${percent}%) elapsed=${((performance.now() - started) / 1000).toFixed(1)}s\n`,
        );
      }
    }
  }
}

if (chunkColors > 0) {
  chunkPerColorTimes.push((performance.now() - chunkStart) / chunkColors);
}
elapsedMs = performance.now() - started;
console.log(`\nSweep: ${TOTAL.toLocaleString('en-US')} colors in ${(elapsedMs / 1000).toFixed(1)}s`);
console.log(`Total time: ${(elapsedMs / 1000).toFixed(1)}s`);

function worstCheck7Value(): number {
  return worstCheck7?.value ?? Number.NEGATIVE_INFINITY;
}

console.log('\n=== C1 assertions ===');
if (failures.size === 0) {
  console.log('Failures: none');
} else {
  console.log(`Failures: ${[...failures.entries()].map(([code, count]) => `${code}=${count.toLocaleString('en-US')}`).join(', ')}`);
  for (const [code, detail] of [...failureExamples].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${code}: ${detail}`);
  }
}

console.log('\n=== C2: timing quantiles ===');
printQuantiles('Full pipeline per color (chunked)', chunkPerColorTimes, ' us');
printQuantiles('generateShades sampled', generateTimes, ' ms');
printQuantiles('validateScale sampled', validateTimes, ' ms');

console.log('\n=== C3: clipping ratios ===');
const totalNonSlotOutputs = TOTAL * (SHADES.length - 1);
console.log(`Clip events: ${clipMagnitude.count.toLocaleString('en-US')} of ${totalNonSlotOutputs.toLocaleString('en-US')} non-slot shade outputs (${((clipMagnitude.count / totalNonSlotOutputs) * 100).toFixed(3)}%)`);
console.log(`(Denominator is sum over scales of (11 - 1) non-slot outputs = ${TOTAL.toLocaleString('en-US')} scales * 10 shades.)`);
printStat('Clipped chroma magnitude', clipMagnitude, 9);
printStat('Clipped chroma ratio', clipRatio, 6);
for (const [bucket, count] of [...clipBucketCounts].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`  ${bucket}: ${count.toLocaleString('en-US')}`);
}
console.log('Clip events by slot:');
for (const shade of SHADES) console.log(`  ${String(shade).padStart(3)}: ${(clippedBySlot.get(shade) ?? 0).toLocaleString('en-US')}`);
console.log('Clip events by generated shade:');
for (const shade of SHADES) console.log(`  ${String(shade).padStart(3)}: ${(clippedByShade.get(shade) ?? 0).toLocaleString('en-US')}`);
if (worstClip) console.log(`Worst clip ratio: ${fmt(worstClip.value, 6)} at ${worstClip.hex} slot=${worstClip.slot} shade=${worstClip.shade}`);
printPerShadeClippingTable();

console.log('\n=== C4: quality distributions ===');
console.log('Validation errors by code:');
if (errorCounts.size === 0) console.log('  none');
else for (const [code, count] of [...errorCounts].sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${code}: ${count.toLocaleString('en-US')}`);
console.log('Validation warnings by code:');
if (warningCounts.size === 0) console.log('  none');
else for (const [code, count] of [...warningCounts].sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${code}: ${count.toLocaleString('en-US')}`);
printStat('Check 7 OKLab drift', check7, 9);
if (worstCheck7) console.log(`Worst check 7: ${fmt(worstCheck7.value, 9)} at ${worstCheck7.hex} slot=${worstCheck7.slot} shade=${worstCheck7.shade}`);
printStat('Check 11 hue drift (degrees)', hueDrift, 6);
if (worstHueDrift) console.log(`Worst hue drift: ${fmt(worstHueDrift.value, 6)} at ${worstHueDrift.hex} slot=${worstHueDrift.slot} shade=${worstHueDrift.shade}`);
printStat('Check 9 min lightness step', minStep, 9);
printStat('Check 10 step ratio', stepRatio, 6);
printStat('Normalized max/min adjacent step ratio', normalizedRatio, 6);

console.log('\nSlot histogram:');
for (const shade of SHADES) {
  const count = slotCounts.get(shade) ?? 0;
  console.log(`  ${String(shade).padStart(3)}: ${count.toLocaleString('en-US')} (${((count / TOTAL) * 100).toFixed(3)}%)`);
}

edgeSlots();
immutability();

for (const hex of ['#7D8C82', '#F0F7F2', '#0E1310']) {
  fixtures.push(buildFixture(hex));
}
writeFixtures();

console.log(`\nFINAL: ${failures.size === 0 ? 'PASS' : 'FAIL'}`);


