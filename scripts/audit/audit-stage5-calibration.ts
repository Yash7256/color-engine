/**
 * Stage 5 audit item 4: full 16,777,216-color calibration of validateScale.
 * Report only: never modifies src/.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-calibration.ts
 */

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import {
  ANCHOR_LIGHTNESS,
  ENDPOINT_TOLERANCE,
  HEX_ROUNDTRIP_TOLERANCE,
  HUE_CHECK_MIN_CHROMA,
  HUE_DRIFT_MAX,
  INTENDED_HUE_TOLERANCE,
  MIN_LIGHTNESS_STEP,
  MIN_LIGHTNESS_STEP_ERROR,
  SHADES,
  STEP_RATIO_MAX,
} from '../../src/adaptive-harmony/constants.ts';
import type { Shade } from '../../src/adaptive-harmony/constants.ts';
import { generateShades } from '../../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { validateScale } from '../../src/adaptive-harmony/validate-scale.ts';
import type { ScaleIssueCode } from '../../src/adaptive-harmony/validate-scale.ts';
import {
  linearRgbToOklab,
  oklabToOklch,
  srgbToLinear,
} from '../../src/core/color-conversion.ts';
import { normalizeHue, oklabDistance } from '../../src/core/color-math.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import type { OKLCH } from '../../src/core/color-types.ts';
import { hexByte, Histogram, TopK } from './audit-stage5-lib.ts';

const TOTAL = 16_777_216;
const PROGRESS_EVERY = 1_048_576;
const START_MS = performance.now();

console.log('=== Stage 5 audit item 4: full calibration (all 16,777,216 sRGB colors) ===');
console.log(
  `Thresholds: HEX_ROUNDTRIP_TOLERANCE=${HEX_ROUNDTRIP_TOLERANCE}, ` +
    `MIN_LIGHTNESS_STEP_ERROR=${MIN_LIGHTNESS_STEP_ERROR}, MIN_LIGHTNESS_STEP=${MIN_LIGHTNESS_STEP}, ` +
    `STEP_RATIO_MAX=${STEP_RATIO_MAX}, HUE_DRIFT_MAX=${HUE_DRIFT_MAX}, ` +
    `HUE_CHECK_MIN_CHROMA=${HUE_CHECK_MIN_CHROMA}, INTENDED_HUE_TOLERANCE=${INTENDED_HUE_TOLERANCE}, ` +
    `ENDPOINT_TOLERANCE=${ENDPOINT_TOLERANCE}`,
);
console.log('Check 10 quantity: max/min NORMALIZED final-HEX adjacent OKLab distance ratio (distance / anchor Î”L).');
console.log('Check 11a error: intended oklch.h vs primary hue (c >= ACHROMATIC_EPSILON).');
console.log('Check 11b warning: final-HEX hue vs primary hue (intended c >= HUE_CHECK_MIN_CHROMA).');

const errorCounts = new Map<ScaleIssueCode, number>();
const warningCounts = new Map<ScaleIssueCode, number>();
let okScales = 0;

// Check 7: OKLab round-trip distance (intended oklch vs final HEX-derived OKLCH).
const check7Histogram = new Histogram(0.02, 20_000);
interface Check7Case {
  distance: number;
  primary: string;
  slot: Shade;
  shade: Shade;
  finalHex: string;
  intended: OKLCH;
  fromHex: OKLCH;
}
const worstCheck7 = new TopK<Check7Case>(10, (a, b) => b.distance - a.distance);
const maxCheck7ByShade = new Map<Shade, Check7Case>();

// Check 9: minimum adjacent lightness difference from final HEX L.
const check9Histogram = new Histogram(0.1, 10_000);
const check9Thresholds = [MIN_LIGHTNESS_STEP_ERROR, 0.010, 0.015, MIN_LIGHTNESS_STEP, 0.025, 0.030] as const;
const check9Counts = new Map<number, number>();
const check9SlotByThreshold = new Map<number, Map<Shade, number>>();
for (const t of check9Thresholds) {
  check9Counts.set(t, 0);
  check9SlotByThreshold.set(t, new Map());
}
interface Check9Case {
  minDiff: number;
  primary: string;
  slot: Shade;
  pairIndex: number;
  lighterShade: Shade;
  darkerShade: Shade;
}
const smallestCheck9 = new TopK<Check9Case>(10, (a, b) => a.minDiff - b.minDiff);
let negativeCheck9Diff = 0;

// Check 10: NORMALIZED step (adjacent OKLab distance / anchor lightness step).
const normalizedRatioHistogram = new Histogram(20, 20_000);
const normalizedRatioThresholds = [2, 2.5, 3, STEP_RATIO_MAX, 5] as const;
const normalizedRatioCounts = new Map<number, number>();
for (const t of normalizedRatioThresholds) normalizedRatioCounts.set(t, 0);
const pairOfMax = new Uint32Array(10);
const pairOfMin = new Uint32Array(10);
interface Check10Case {
  ratio: number;
  primary: string;
  slot: Shade;
  steps: number[];
  maxPair: number;
  minPair: number;
}
const worstCheck10 = new TopK<Check10Case>(20, (a, b) => b.ratio - a.ratio);

// Check 11: intended-hue drift and final-HEX-hue drift (degrees, non-slot).
const intendedHueDriftHistogram = new Histogram(10, 10_000);
const hexHueDriftHistogram = new Histogram(10, 10_000);
const hueGates = [0.03, HUE_CHECK_MIN_CHROMA, 0.015] as const;
const hueLimits = [1, 2, 3, 4, HUE_DRIFT_MAX] as const;
const hexHueAbove = new Map<string, number>();
for (const gate of hueGates) {
  for (const limit of hueLimits) hexHueAbove.set(`${gate}:${limit}`, 0);
}
let check11Samples = 0;
let maxIntendedHueDrift = 0;
let maxHexHueDrift = 0;

// (f) Endpoint deviation for scales where 50 / 950 are not the slot.
const endpoint50Histogram = new Histogram(0.2, 20_000);
const endpoint950Histogram = new Histogram(0.2, 20_000);
let endpoint50Count = 0;
let endpoint950Count = 0;

const anchorSteps: number[] = [];
for (let i = 1; i < SHADES.length; i += 1) {
  const prev = SHADES[i - 1] as Shade;
  const curr = SHADES[i] as Shade;
  anchorSteps.push(ANCHOR_LIGHTNESS[prev] - ANCHOR_LIGHTNESS[curr]);
}

function hueDrift(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

function finalHexOklch(hex: string): OKLCH {
  // Generated HEX is always uppercase #RRGGBB; decode directly to avoid parseHex overhead.
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return oklabToOklch(linearRgbToOklab(srgbToLinear({ r, g, b })));
}

for (let r = 0; r < 256; r += 1) {
  const rHex = hexByte(r);
  for (let g = 0; g < 256; g += 1) {
    const gHex = hexByte(g);
    for (let b = 0; b < 256; b += 1) {
      const hex = `#${rHex}${gHex}${hexByte(b)}`;
      const parsedResult = parseHex(hex);
      if (!parsedResult.ok) continue;
      const parsed = parsedResult.value;
      const analysis = analyzePrimary(parsed);
      const slot = getShadePosition(analysis.oklch.l);
      const scale = generateShades(parsed, analysis, slot);
      const validation = validateScale(scale, parsed, analysis, slot);
      if (validation.ok) okScales += 1;

      for (const issue of validation.errors) {
        errorCounts.set(issue.code, (errorCounts.get(issue.code) ?? 0) + 1);
      }
      for (const issue of validation.warnings) {
        warningCounts.set(issue.code, (warningCounts.get(issue.code) ?? 0) + 1);
      }

      const fromHex: OKLCH[] = [];
      for (let i = 0; i < SHADES.length; i += 1) {
        const shade = SHADES[i] as Shade;
        const entry = scale[shade];
        const derived = finalHexOklch(entry.hex);
        fromHex.push(derived);

        // Check 7 distribution.
        const distance = oklabDistance(entry.oklch, derived);
        check7Histogram.add(distance);
        const c7: Check7Case = {
          distance,
          primary: hex,
          slot,
          shade,
          finalHex: entry.hex,
          intended: entry.oklch,
          fromHex: derived,
        };
        worstCheck7.add(c7);
        const currentMax = maxCheck7ByShade.get(shade);
        if (!currentMax || distance > currentMax.distance) maxCheck7ByShade.set(shade, c7);

        // Check 11a/11b: intended and final-HEX hue drift for non-slot shades,
        // plus final-HEX drift counts at chroma gates 0.03 / HUE_CHECK_MIN_CHROMA / 0.015.
        if (shade !== slot) {
          const intendedDrift = hueDrift(entry.oklch.h, analysis.oklch.h);
          const hexDrift = hueDrift(derived.h, analysis.oklch.h);
          if (entry.oklch.c >= HUE_CHECK_MIN_CHROMA) {
            check11Samples += 1;
            intendedHueDriftHistogram.add(intendedDrift);
            hexHueDriftHistogram.add(hexDrift);
            if (intendedDrift > maxIntendedHueDrift) maxIntendedHueDrift = intendedDrift;
            if (hexDrift > maxHexHueDrift) maxHexHueDrift = hexDrift;
          }
          for (const gate of hueGates) {
            if (entry.oklch.c < gate) continue;
            for (const limit of hueLimits) {
              if (hexDrift > limit) {
                const key = `${gate}:${limit}`;
                hexHueAbove.set(key, (hexHueAbove.get(key) ?? 0) + 1);
              }
            }
          }
        }
      }

      // Check 9 (final HEX L) + Check 10 (normalized steps) in one adjacent pass.
      let minCheck9 = Number.POSITIVE_INFINITY;
      let minCheck9Pair = 0;
      const normalizedSteps: number[] = [];
      for (let i = 1; i < SHADES.length; i += 1) {
        const rawDiff = (fromHex[i - 1] as OKLCH).l - (fromHex[i] as OKLCH).l;
        if (rawDiff < 0) negativeCheck9Diff += 1;
        const diff = Math.abs(rawDiff);
        if (diff < minCheck9) {
          minCheck9 = diff;
          minCheck9Pair = i - 1;
        }
        const prevHex = fromHex[i - 1] as OKLCH;
        const currHex = fromHex[i] as OKLCH;
        normalizedSteps.push(oklabDistance(prevHex, currHex) / (anchorSteps[i - 1] as number));
      }
      check9Histogram.add(minCheck9);
      for (const t of check9Thresholds) {
        if (minCheck9 < t) {
          check9Counts.set(t, (check9Counts.get(t) ?? 0) + 1);
          const bySlot = check9SlotByThreshold.get(t);
          bySlot?.set(slot, (bySlot.get(slot) ?? 0) + 1);
        }
      }
      smallestCheck9.add({
        minDiff: minCheck9,
        primary: hex,
        slot,
        pairIndex: minCheck9Pair,
        lighterShade: SHADES[minCheck9Pair] as Shade,
        darkerShade: SHADES[minCheck9Pair + 1] as Shade,
      });

      let minNorm = Number.POSITIVE_INFINITY;
      let maxNorm = 0;
      let minPair = 0;
      let maxPair = 0;
      for (let i = 0; i < normalizedSteps.length; i += 1) {
        const value = normalizedSteps[i] as number;
        if (value > 0 && value < minNorm) {
          minNorm = value;
          minPair = i;
        }
        if (value > maxNorm) {
          maxNorm = value;
          maxPair = i;
        }
      }
      if (minNorm > 0 && minNorm < Number.POSITIVE_INFINITY) {
        const ratio = maxNorm / minNorm;
        normalizedRatioHistogram.add(ratio);
        for (const t of normalizedRatioThresholds) {
          if (ratio > t) normalizedRatioCounts.set(t, (normalizedRatioCounts.get(t) ?? 0) + 1);
        }
        pairOfMax[maxPair] = (pairOfMax[maxPair] ?? 0) + 1;
        pairOfMin[minPair] = (pairOfMin[minPair] ?? 0) + 1;
        worstCheck10.add({
          ratio,
          primary: hex,
          slot,
          steps: normalizedSteps,
          maxPair,
          minPair,
        });
      }

      // (f) Endpoint deviations.
      if (slot !== 50) {
        endpoint50Histogram.add(Math.abs((fromHex[0] as OKLCH).l - ANCHOR_LIGHTNESS[50]));
        endpoint50Count += 1;
      }
      if (slot !== 950) {
        endpoint950Histogram.add(Math.abs((fromHex[10] as OKLCH).l - ANCHOR_LIGHTNESS[950]));
        endpoint950Count += 1;
      }

      const done = r * 65_536 + g * 256 + b + 1;
      if (done % PROGRESS_EVERY === 0) {
        const elapsed = (performance.now() - START_MS) / 1000;
        const eta = elapsed * (TOTAL / done - 1);
        console.log(
          `  progress ${done.toLocaleString('en-US')}/${TOTAL.toLocaleString('en-US')} ` +
            `elapsed=${elapsed.toFixed(1)}s eta=${eta.toFixed(1)}s errors=${errorCounts.size}`,
        );
      }
    }
  }
}

function printHistogram(label: string, h: Histogram, quantiles: number[]): void {
  console.log(
    `${label}: n=${h.count.toLocaleString('en-US')} ` +
      quantiles.map((p) => `p${p}=${h.quantile(p).toFixed(6)}`).join(' ') +
      ` max=${h.maxValue.toFixed(6)} min=${h.min.toFixed(6)} overflow>${h.max}=${h.overflow}`,
  );
}

console.log('\n=== (a) validateScale issue counts over all 16,777,216 scales ===');
console.log(`ok=true scales: ${okScales.toLocaleString('en-US')}/${TOTAL.toLocaleString('en-US')}`);
console.log('Errors by code:');
if (errorCounts.size === 0) console.log('  none');
else for (const [code, count] of [...errorCounts].sort()) console.log(`  ${code}: ${count.toLocaleString('en-US')}`);
console.log('Warnings by code:');
if (warningCounts.size === 0) console.log('  none');
else for (const [code, count] of [...warningCounts].sort()) console.log(`  ${code}: ${count.toLocaleString('en-US')}`);

console.log('\n=== (b) Check 7: final-HEX OKLab round-trip distance ===');
printHistogram('all shade distances (p50/p99/p99.9/max)', check7Histogram, [0.5, 0.99, 0.999]);
console.log('max per shade:');
for (const shade of SHADES) {
  const entry = maxCheck7ByShade.get(shade);
  if (!entry) continue;
  console.log(
    `  ${String(shade).padStart(3)}: ${entry.distance.toFixed(6)} ` +
      `(primary=${entry.primary} slot=${entry.slot} final=${entry.finalHex})`,
  );
}
console.log('worst 10 cases:');
for (const [i, entry] of worstCheck7.values().entries()) {
  console.log(
    `  ${i + 1}. ${entry.primary} slot=${entry.slot} shade=${entry.shade} final=${entry.finalHex} ` +
      `distance=${entry.distance.toFixed(6)} intended={l:${entry.intended.l.toFixed(6)},c:${entry.intended.c.toFixed(6)},h:${entry.intended.h.toFixed(6)}} ` +
      `fromHex={l:${entry.fromHex.l.toFixed(6)},c:${entry.fromHex.c.toFixed(6)},h:${entry.fromHex.h.toFixed(6)}}`,
  );
}

console.log('\n=== (c) Check 9: minimum adjacent lightness difference from FINAL HEX L ===');
console.log(`Thresholds: MIN_LIGHTNESS_STEP_ERROR=${MIN_LIGHTNESS_STEP_ERROR}, MIN_LIGHTNESS_STEP=${MIN_LIGHTNESS_STEP}.`);
printHistogram('per-scale min |Î”L| from final HEX (p0.1/p1/p5/p50)', check9Histogram, [0.001, 0.01, 0.05, 0.5]);
console.log(`negative differences (non-decreasing): ${negativeCheck9Diff}`);
console.log('counts of scales below threshold:');
for (const t of check9Thresholds) {
  console.log(`  < ${t.toFixed(3)}: ${(check9Counts.get(t) ?? 0).toLocaleString('en-US')}`);
}
console.log('slot distribution of scales below threshold:');
for (const t of check9Thresholds) {
  const bySlot = check9SlotByThreshold.get(t);
  const parts = SHADES.map((s) => `${s}:${bySlot?.get(s) ?? 0}`).join(' ');
  console.log(`  < ${t.toFixed(3)}: ${parts}`);
}
console.log('10 smallest per-scale min |Î”L| (from final HEX):');
for (const [i, entry] of smallestCheck9.values().entries()) {
  console.log(
    `  ${i + 1}. ${entry.primary} slot=${entry.slot} pair=${entry.lighterShade}->${entry.darkerShade} ` +
      `minDiff=${entry.minDiff.toFixed(8)}`,
  );
}

console.log('\n=== (d) Check 10: NORMALIZED adjacent step ratio (final-HEX) ===');
console.log(`Threshold: STEP_RATIO_MAX=${STEP_RATIO_MAX}.`);
console.log('NORMALIZED step = final-HEX adjacent OKLab distance / (ANCHOR_LIGHTNESS[prev] - ANCHOR_LIGHTNESS[curr]).');
printHistogram('per-scale max/min NORMALIZED step ratio (p50/p90/p95/p99/p99.9/max)', normalizedRatioHistogram, [0.5, 0.9, 0.95, 0.99, 0.999]);
console.log('counts above threshold:');
for (const t of normalizedRatioThresholds) {
  console.log(`  > ${t}: ${(normalizedRatioCounts.get(t) ?? 0).toLocaleString('en-US')}`);
}
console.log('which pair index produces MAX normalized step:');
for (let i = 0; i < 10; i += 1) {
  console.log(
    `  ${SHADES[i]}->${SHADES[i + 1]}: ${pairOfMax[i]?.toLocaleString('en-US') ?? 0}`,
  );
}
console.log('which pair index produces MIN normalized step:');
for (let i = 0; i < 10; i += 1) {
  console.log(
    `  ${SHADES[i]}->${SHADES[i + 1]}: ${pairOfMin[i]?.toLocaleString('en-US') ?? 0}`,
  );
}
console.log('20 worst scales by normalized max/min ratio:');
for (const [i, entry] of worstCheck10.values().entries()) {
  console.log(
    `  ${i + 1}. ${entry.primary} slot=${entry.slot} ratio=${entry.ratio.toFixed(4)} ` +
      `maxPair=${SHADES[entry.maxPair]}->${SHADES[entry.maxPair + 1]} ` +
      `minPair=${SHADES[entry.minPair]}->${SHADES[entry.minPair + 1]} ` +
      `steps=[${entry.steps.map((s) => s.toFixed(4)).join(',')}]`,
  );
}

console.log('\n=== (e) Check 11: intended-hue drift vs final-HEX-hue drift (degrees) ===');
console.log(`11a error: intended hue drift > ${INTENDED_HUE_TOLERANCE} deg; 11b warning: final-HEX hue drift > ${HUE_DRIFT_MAX} deg.`);
console.log(`Population: non-slot shades with intended c >= ${HUE_CHECK_MIN_CHROMA}; samples=${check11Samples.toLocaleString('en-US')}.`);
printHistogram('intended-hue drift (p50/p90/p99/p99.9/max)', intendedHueDriftHistogram, [0.5, 0.9, 0.99, 0.999]);
console.log(`exact max intended-hue drift: ${maxIntendedHueDrift.toFixed(6)} deg`);
printHistogram('final-HEX-hue drift (p50/p90/p99/p99.9/max)', hexHueDriftHistogram, [0.5, 0.9, 0.99, 0.999]);
console.log(`exact max final-HEX-hue drift: ${maxHexHueDrift.toFixed(6)} deg`);
console.log('final-HEX-hue drift counts above threshold by chroma gate:');
for (const gate of hueGates) {
  const parts = [1, 2, 3, 4, 5].map(
    (limit) => `>${limit}deg:${(hexHueAbove.get(`${gate}:${limit}`) ?? 0).toLocaleString('en-US')}`,
  );
  console.log(`  c >= ${gate.toFixed(3)}: ${parts.join('  ')}`);
}

console.log(`\n=== (f) Endpoint deviation (final HEX L vs anchor L, ENDPOINT_TOLERANCE=${ENDPOINT_TOLERANCE}) ===`);
console.log(`50 anchor=${ANCHOR_LIGHTNESS[50]} (n=${endpoint50Count.toLocaleString('en-US')}), 950 anchor=${ANCHOR_LIGHTNESS[950]} (n=${endpoint950Count.toLocaleString('en-US')})`);
printHistogram('shade 50 |HEX L - 0.97| (p50/p90/p99/p99.9/max)', endpoint50Histogram, [0.5, 0.9, 0.99, 0.999]);
printHistogram('shade 950 |HEX L - 0.18| (p50/p90/p99/p99.9/max)', endpoint950Histogram, [0.5, 0.9, 0.99, 0.999]);

console.log(`\nTotal time: ${((performance.now() - START_MS) / 1000).toFixed(2)}s`);
