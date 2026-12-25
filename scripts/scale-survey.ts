import { analyzePrimary } from '../src/adaptive-harmony/analyze-primary.ts';
import {
  ANCHOR_LIGHTNESS,
  ENDPOINT_TOLERANCE,
  HEX_ROUNDTRIP_TOLERANCE,
  HUE_CHECK_MIN_CHROMA,
  HUE_DRIFT_MAX,
  MIN_LIGHTNESS_STEP,
  MIN_LIGHTNESS_STEP_ERROR,
  SHADES,
  STEP_RATIO_MAX,
} from '../src/adaptive-harmony/constants.ts';
import type { Shade } from '../src/adaptive-harmony/constants.ts';
import { generateShades } from '../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../src/adaptive-harmony/shade-position.ts';
import { validateScale } from '../src/adaptive-harmony/validate-scale.ts';
import { hexToOklch } from '../src/core/color-conversion.ts';
import { normalizeHue, oklabDistance } from '../src/core/color-math.ts';
import { parseHex } from '../src/core/color-parser.ts';
import type { OKLCH } from '../src/core/color-types.ts';

interface Stats {
  count: number;
  min: number;
  max: number;
  median: number;
}

interface Check7Case {
  distance: number;
  primary: string;
  slot: Shade;
  shade: Shade;
  intended: OKLCH;
  finalHex: string;
  fromHex: OKLCH;
}

interface MinStepWarning {
  primary: string;
  slot: Shade;
  shade: Shade;
  l: number;
}

function stats(values: number[]): Stats | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  return { count: sorted.length, min: sorted[0], max: sorted[sorted.length - 1], median };
}

function printStats(label: string, value: Stats | null): void {
  if (value === null) {
    console.log(`${label}: no samples`);
    return;
  }
  console.log(
    `${label}: min=${value.min.toFixed(6)} median=${value.median.toFixed(6)} ` +
      `max=${value.max.toFixed(6)} (n=${value.count})`,
  );
}

function fmtOklch(color: OKLCH): string {
  return `{l:${color.l.toFixed(6)}, c:${color.c.toFixed(6)}, h:${color.h.toFixed(6)}}`;
}

function fmtCase(entry: Check7Case): string {
  return (
    `${entry.primary.padEnd(7)} slot=${String(entry.slot).padStart(3)} ` +
    `shade=${String(entry.shade).padStart(3)} ` +
    `intended=${fmtOklch(entry.intended)} final=${entry.finalHex} ` +
    `fromHex=${fmtOklch(entry.fromHex)} distance=${entry.distance.toFixed(6)}`
  );
}

function hueDrift(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

const STEP = 5;
const values: number[] = [];
for (let v = 0; v <= 255; v += STEP) {
  values.push(v);
}

const warningColors = new Map<string, Set<string>>();
const errorCounts = new Map<string, number>();
const check7Buckets = {
  aboveTolerance: 0,
  above010: 0,
  above015: 0,
  above020: 0,
};
const worstCheck7: Check7Case[] = [];
const maxCheck7ByShade = new Map<Shade, Check7Case>();
const minStepWarnings: MinStepWarning[] = [];
const hueDrifts: number[] = [];
let maxCheck7Distance = 0;

const pairKeys: string[] = [];
const normalizedByPair = new Map<string, number[]>();
for (let index = 1; index < SHADES.length; index += 1) {
  const prev = SHADES[index - 1] as Shade;
  const curr = SHADES[index] as Shade;
  const key = `${prev}->${curr}`;
  pairKeys.push(key);
  normalizedByPair.set(key, []);
}
const normalizedRatios: number[] = [];

function recordWorst(entry: Check7Case): void {
  if (worstCheck7.length < 10) {
    worstCheck7.push(entry);
    worstCheck7.sort((a, b) => b.distance - a.distance);
    return;
  }
  const last = worstCheck7[worstCheck7.length - 1];
  if (last && entry.distance > last.distance) {
    worstCheck7[worstCheck7.length - 1] = entry;
    worstCheck7.sort((a, b) => b.distance - a.distance);
  }
}

for (const r of values) {
  for (const g of values) {
    for (const b of values) {
      const hex =
        '#' +
        r.toString(16).padStart(2, '0').toUpperCase() +
        g.toString(16).padStart(2, '0').toUpperCase() +
        b.toString(16).padStart(2, '0').toUpperCase();

      const parsedResult = parseHex(hex);
      if (!parsedResult.ok) {
        continue;
      }
      const parsed = parsedResult.value;
      const analysis = analyzePrimary(parsed);
      const slot = getShadePosition(analysis.oklch.l);
      const scale = generateShades(parsed, analysis, slot);
      const validation = validateScale(scale, parsed, analysis, slot);

      for (const issue of validation.errors) {
        errorCounts.set(issue.code, (errorCounts.get(issue.code) ?? 0) + 1);
      }
      for (const issue of validation.warnings) {
        if (!warningColors.has(issue.code)) {
          warningColors.set(issue.code, new Set<string>());
        }
        warningColors.get(issue.code)?.add(hex);
        if (issue.code === 'MIN_LIGHTNESS_STEP') {
          minStepWarnings.push({
            primary: hex,
            slot,
            shade: issue.shade as Shade,
            l: issue.value as number,
          });
        }
      }

      for (const shade of SHADES) {
        const fromHexResult = hexToOklch(scale[shade].hex);
        if (!fromHexResult.ok) {
          continue;
        }
        const distance = oklabDistance(scale[shade].oklch, fromHexResult.value);
        if (distance > HEX_ROUNDTRIP_TOLERANCE) check7Buckets.aboveTolerance += 1;
        if (distance > 0.01) check7Buckets.above010 += 1;
        if (distance > maxCheck7Distance) maxCheck7Distance = distance;
        if (distance > 0.015) check7Buckets.above015 += 1;
        if (distance > 0.02) check7Buckets.above020 += 1;

        const entry: Check7Case = {
          distance,
          primary: hex,
          slot,
          shade,
          intended: scale[shade].oklch,
          finalHex: scale[shade].hex,
          fromHex: fromHexResult.value,
        };
        recordWorst(entry);
        const currentMax = maxCheck7ByShade.get(shade);
        if (!currentMax || distance > currentMax.distance) {
          maxCheck7ByShade.set(shade, entry);
        }
      }

      const fromHexColors = SHADES.map((shade) => hexToOklch(scale[shade].hex));
      const normalizedSteps: number[] = [];
      for (let index = 1; index < SHADES.length; index += 1) {
        const prev = SHADES[index - 1] as Shade;
        const curr = SHADES[index] as Shade;
        const key = `${prev}->${curr}`;
        const anchorStep = ANCHOR_LIGHTNESS[prev] - ANCHOR_LIGHTNESS[curr];
        const prevHex = fromHexColors[index - 1];
        const currHex = fromHexColors[index];
        if (!prevHex?.ok || !currHex?.ok || anchorStep <= 0) {
          continue;
        }
        const normalized = oklabDistance(prevHex.value, currHex.value) / anchorStep;
        normalizedSteps.push(normalized);
        normalizedByPair.get(key)?.push(normalized);
      }
      const positive = normalizedSteps.filter((value) => value > 0);
      if (positive.length > 0) {
        normalizedRatios.push(Math.max(...positive) / Math.min(...positive));
      }

      for (const [index, shade] of SHADES.entries()) {
        if (shade === slot || scale[shade].oklch.c < HUE_CHECK_MIN_CHROMA) {
          continue;
        }
        const fromHex = fromHexColors[index];
        if (fromHex?.ok) {
          hueDrifts.push(hueDrift(fromHex.value.h, analysis.oklch.h));
        }
      }
    }
  }
}

console.log(`Surveyed ${values.length ** 3} colors (every ${STEP}th RGB channel).`);

console.log('Errors by code:');
if (errorCounts.size === 0) {
  console.log('  none');
} else {
  for (const [code, count] of [...errorCounts].sort()) {
    console.log(`  ${code}: ${count}`);
  }
}

console.log('Colors per warning code:');
if (warningColors.size === 0) {
  console.log('  none');
} else {
  for (const [code, colors] of [...warningColors].sort()) {
    console.log(`  ${code}: ${colors.size}`);
  }
}

console.log(`Check 7 (HEX_ROUNDTRIP_TOLERANCE=${HEX_ROUNDTRIP_TOLERANCE}) distance counts:`);
console.log(`  above tolerance (${HEX_ROUNDTRIP_TOLERANCE}): ${check7Buckets.aboveTolerance}`);
console.log(`  above 0.010: ${check7Buckets.above010}`);
console.log(`  above 0.015: ${check7Buckets.above015}`);
console.log(`  above 0.020: ${check7Buckets.above020}`);

console.log('Check 7 worst 10 cases:');
for (const [index, entry] of worstCheck7.entries()) {
  console.log(`  ${index + 1}. ${fmtCase(entry)}`);
}

console.log('Check 7 maximum per shade:');
for (const shade of SHADES) {
  const entry = maxCheck7ByShade.get(shade);
  if (!entry) {
    console.log(`  ${String(shade).padStart(3)}: no samples`);
    continue;
  }
  console.log(
    `  ${String(shade).padStart(3)}: ${entry.distance.toFixed(6)} ` +
      `(primary=${entry.primary}, slot=${entry.slot})`,
  );
}

console.log('MIN_LIGHTNESS_STEP warnings (primary HEX, slot, shade, L step):');
if (minStepWarnings.length === 0) {
  console.log('  none');
} else {
  for (const warning of minStepWarnings) {
    console.log(
      `  ${warning.primary} slot=${warning.slot} shade=${warning.shade} ` +
        `L=${warning.l.toFixed(6)}`,
    );
  }
}

console.log('Normalized adjacent step distribution (final-HEX oklabDistance / anchor ΔL):');
for (const key of pairKeys) {
  printStats(`  ${key}`, stats(normalizedByPair.get(key) ?? []));
}

printStats('Normalized max/min ratio per scale', stats(normalizedRatios));
printStats(
  `Check 11b final-HEX hue drift (degrees, c >= ${HUE_CHECK_MIN_CHROMA})`,
  stats(hueDrifts),
);
console.log(
  `Thresholds: HEX_ROUNDTRIP_TOLERANCE=${HEX_ROUNDTRIP_TOLERANCE}, ` +
    `MIN_LIGHTNESS_STEP_ERROR=${MIN_LIGHTNESS_STEP_ERROR}, MIN_LIGHTNESS_STEP=${MIN_LIGHTNESS_STEP}, ` +
    `STEP_RATIO_MAX=${STEP_RATIO_MAX}, HUE_DRIFT_MAX=${HUE_DRIFT_MAX}, ` +
    `HUE_CHECK_MIN_CHROMA=${HUE_CHECK_MIN_CHROMA}, ENDPOINT_TOLERANCE=${ENDPOINT_TOLERANCE}`,
);
console.log(
  `Check 7 maximum distance: ${maxCheck7Distance.toFixed(6)} (tolerance ${HEX_ROUNDTRIP_TOLERANCE})`,
);

for (const hex of ['#7D8C82', '#F0F7F2', '#0E1310']) {
  const parsedResult = parseHex(hex);
  if (!parsedResult.ok) {
    continue;
  }
  const parsed = parsedResult.value;
  const analysis = analyzePrimary(parsed);
  const slot = getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed, analysis, slot);
  console.log(
    `\nGenerated scale for ${hex} (slot=${slot}, isAchromatic=${analysis.isAchromatic}, ` +
      `primary=${fmtOklch(analysis.oklch)}):`,
  );
  for (const shade of SHADES) {
    console.log(
      `  ${String(shade).padStart(3)}: ${scale[shade].hex}  ${fmtOklch(scale[shade].oklch)}`,
    );
  }
}
