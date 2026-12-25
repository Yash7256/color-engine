import { converter } from 'culori';
import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import {
  hexToOklch,
  linearRgbToOklab,
  oklchToHex,
  srgbToLinear,
} from '../../src/core/color-conversion.ts';
import { ACHROMATIC_EPSILON, isAchromatic } from '../../src/core/color-math.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import type { OKLCH, ParsedHex, Rgb255 } from '../../src/core/color-types.ts';

const HEX_BYTES = Array.from({ length: 256 }, (_, index) =>
  index.toString(16).toUpperCase().padStart(2, '0'),
);
const TOTAL = 256 * 256 * 256;

function format(value: number, digits = 6): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function fmtOklch(color: OKLCH): string {
  return `L=${format(color.l)} C=${format(color.c)} H=${format(color.h, 3)}`;
}

function circularHueDelta(a: number, b: number): number {
  const raw = Math.abs(a - b) % 360;
  return Math.min(raw, 360 - raw);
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

// ---------------------------------------------------------------------------
// Items 1, 2, 6: one exhaustive pass over all 16,777,216 sRGB colors.
// ---------------------------------------------------------------------------
interface LowEntry {
  hex: string;
  l: number;
  c: number;
  h: number;
}

function exhaustivePass(): void {
  console.log('=== Items 1/2/6: exhaustive 16.7M HEX -> OKLCH -> HEX pass ===');
  const started = performance.now();

  let mismatches = 0;
  const firstMismatches: Array<{ hex: string; roundTripped: string; oklch: OKLCH }> = [];
  let countC001 = 0;
  let countC002 = 0;

  let maxGrayC = -1;
  let maxGrayCHex = '';
  let minNonGrayC = Number.POSITIVE_INFINITY;
  let minNonGrayCHex = '';
  let minNonGrayOklch: OKLCH = { l: NaN, c: NaN, h: NaN };
  const lowestNonGray: LowEntry[] = [];
  let countAchromatic = 0;
  let countNonGrayC001 = 0;
  const nonGrayLowCHues = new Set<number>();
  let countNonGrayAchromatic = 0;
  const nonGrayAchromaticHues = new Map<number, number>();

  let minHue = Number.POSITIVE_INFINITY;
  let maxHue = Number.NEGATIVE_INFINITY;
  let nanHues = 0;
  let nonFiniteLBeforeOutput = 0;
  let lOutsideRange = 0;
  let minL = Number.POSITIVE_INFINITY;
  let maxL = Number.NEGATIVE_INFINITY;
  let previousGrayL = Number.NEGATIVE_INFINITY;
  let grayNonMonotonic = 0;

  let whiteC = Number.NaN;
  let blackC = Number.NaN;

  for (let r = 0; r < 256; r += 1) {
    const rh = HEX_BYTES[r] as string;
    for (let g = 0; g < 256; g += 1) {
      const gh = HEX_BYTES[g] as string;
      for (let b = 0; b < 256; b += 1) {
        const bh = HEX_BYTES[b] as string;
        const hex = `#${rh}${gh}${bh}`;
        const result = hexToOklch(hex);
        if (!result.ok) {
          mismatches += 1;
          if (firstMismatches.length < 20) {
            firstMismatches.push({ hex, roundTripped: '<parse failed>', oklch: { l: NaN, c: NaN, h: NaN } });
          }
          continue;
        }
        const color = result.value;
        const { l, c, h } = color;

        if (c < 0.01) countC001 += 1;
        if (c < 0.02) countC002 += 1;
        if (isAchromatic(c)) countAchromatic += 1;

        const roundTripped = oklchToHex(color);
        if (roundTripped !== hex) {
          mismatches += 1;
          if (firstMismatches.length < 20) {
            firstMismatches.push({ hex, roundTripped, oklch: color });
          }
        }

        if (Number.isNaN(h)) nanHues += 1;
        if (h < minHue) minHue = h;
        if (h > maxHue) maxHue = h;
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
        if (l < 0 || l > 1) lOutsideRange += 1;

        // `oklabToOklch` copies l verbatim, so output L is the pre-output OKLab L.
        // Recompute explicitly to report the pre-output value rather than infer it.
        const preOutputL = linearRgbToOklab(srgbToLinear({ r, g, b } as Rgb255)).l;
        if (!Number.isFinite(preOutputL)) nonFiniteLBeforeOutput += 1;

        const isGray = r === g && g === b;
        if (isGray) {
          if (c > maxGrayC) {
            maxGrayC = c;
            maxGrayCHex = hex;
          }
          if (l < previousGrayL) grayNonMonotonic += 1;
          previousGrayL = l;
          if (hex === '#FFFFFF') whiteC = c;
          if (hex === '#000000') blackC = c;
        } else {
          if (c < minNonGrayC) {
            minNonGrayC = c;
            minNonGrayCHex = hex;
            minNonGrayOklch = color;
          }
          if (c < 0.01) {
            countNonGrayC001 += 1;
            nonGrayLowCHues.add(h);
          }
          if (isAchromatic(c)) {
            countNonGrayAchromatic += 1;
            nonGrayAchromaticHues.set(h, (nonGrayAchromaticHues.get(h) ?? 0) + 1);
          }
          if (lowestNonGray.length < 20 || c < (lowestNonGray[19] as LowEntry).c) {
            lowestNonGray.push({ hex, l, c, h });
            lowestNonGray.sort((a, b) => a.c - b.c || a.hex.localeCompare(b.hex));
            if (lowestNonGray.length > 20) lowestNonGray.pop();
          }
        }
      }
    }
  }

  const elapsed = performance.now() - started;
  console.log(`Sweep: ${TOTAL.toLocaleString('en-US')} colors in ${format(elapsed, 1)} ms`);
  console.log(`\n[Item 1] round-trip mismatches: ${mismatches}`);
  console.log(`  colors with c < 0.01: ${countC001.toLocaleString('en-US')}`);
  console.log(`  colors with c < 0.02: ${countC002.toLocaleString('en-US')}`);
  console.log(`  colors with c < ACHROMATIC_EPSILON (${ACHROMATIC_EPSILON}): ${countAchromatic.toLocaleString('en-US')}`);
  console.log('  first 20 mismatches (hex -> roundTripped, OKLCH):');
  if (firstMismatches.length === 0) {
    console.log('    (none)');
  } else {
    for (const item of firstMismatches) {
      console.log(`    ${item.hex} -> ${item.roundTripped}  ${fmtOklch(item.oklch)}`);
    }
  }

  console.log('\n[Item 2] neutral data:');
  console.log(`  (a) max chroma among 256 exact grays: ${format(maxGrayC, 12)} at ${maxGrayCHex}`);
  console.log(`  (b) min chroma among non-gray colors: ${format(minNonGrayC, 12)} at ${minNonGrayCHex} (${fmtOklch(minNonGrayOklch)})`);
  console.log('  (c) 20 non-gray colors with lowest chroma:');
  lowestNonGray.forEach((entry, index) => {
    console.log(`    ${String(index + 1).padStart(2)}. ${entry.hex}  ${fmtOklch(entry)}`);
  });
  console.log(`  (d) non-gray colors with c < 0.01: ${countNonGrayC001.toLocaleString('en-US')}`);
  console.log(`      distinct hues returned: ${nonGrayLowCHues.size}; range ${nonGrayLowCHues.size === 0 ? '(none)' : `${format(Math.min(...nonGrayLowCHues), 3)}..${format(Math.max(...nonGrayLowCHues), 3)}`}`);
  console.log(`  (e) non-gray colors with c < ACHROMATIC_EPSILON: ${countNonGrayAchromatic.toLocaleString('en-US')}`);
  console.log(`      hues returned for them: ${[...nonGrayAchromaticHues.entries()].map(([h, n]) => `${format(h, 3)} (x${n})`).join(', ') || '(none)'}`);

  console.log('\n[Item 6] range and noise:');
  console.log(`  max |c| for white (#FFFFFF): ${format(Math.abs(whiteC), 12)}`);
  console.log(`  max |c| for black (#000000): ${format(Math.abs(blackC), 12)}`);
  console.log(`  hue range over all colors: min=${format(minHue, 6)} max=${format(maxHue, 6)} NaN=${nanHues}`);
  console.log(`  L before output (OKLab): non-finite=${nonFiniteLBeforeOutput}`);
  console.log(`  L (output) outside [0,1]: ${lOutsideRange}; observed range [${format(minL, 12)}, ${format(maxL, 12)}]`);
  console.log(`  gray ramp L decreases (non-monotonic steps): ${grayNonMonotonic}`);
}

// ---------------------------------------------------------------------------
// Item 3: hue continuity for tinted grays.
// ---------------------------------------------------------------------------
function hueContinuity(): void {
  console.log('\n=== Item 3: hue continuity (OKLCH -> hex -> OKLCH) ===');
  const hues = [0, 90, 180, 270];
  const lightnesses = [0.2, 0.5, 0.8];
  for (const l of lightnesses) {
    for (const h of hues) {
      let firstNonZeroChroma: number | null = null;
      let firstNonZeroHue: number | null = null;
      let achromaticResults = 0;
      let hueDiscardedAboveEpsilon = 0;
      let compared = 0;
      let skipped = 0;
      let maxHueError = 0;
      let samples = '';
      for (let step = 0; step <= 100; step += 1) {
        const c = step * 0.0002; // 0 .. 0.02 inclusive
        let hex: string;
        try {
          hex = oklchToHex({ l, c, h });
        } catch {
          skipped += 1;
          continue;
        }
        const back = hexToOklch(hex);
        if (!back.ok) continue;
        const value = back.value;
        if (!isAchromatic(value.c)) {
          if (firstNonZeroChroma === null) firstNonZeroChroma = c;
          compared += 1;
          maxHueError = Math.max(maxHueError, circularHueDelta(value.h, h));
          if (h !== 0 && value.h === 0) hueDiscardedAboveEpsilon += 1;
        } else {
          achromaticResults += 1;
        }
        if (value.h !== 0 && firstNonZeroHue === null) firstNonZeroHue = c;
        if (step % 25 === 0) {
          samples += ` c=${format(c, 4)}->${hex}:${fmtOklch(value)};`;
        }
      }
      console.log(
        `L=${l} h=${h}: achromatic results ${achromaticResults}/101; hue discarded above epsilon: ${hueDiscardedAboveEpsilon}; first c with c>=epsilon: ${firstNonZeroChroma === null ? 'never' : format(firstNonZeroChroma, 4)}; first c with h!=0: ${firstNonZeroHue === null ? 'never' : format(firstNonZeroHue, 4)}; max circular hue error where c>=epsilon: ${format(maxHueError, 4)} deg (${compared} compared); skipped out-of-gamut=${skipped}${samples}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Item 4: reference accuracy vs culori (200k seeded random + 256 grays).
// ---------------------------------------------------------------------------
const toCuloriOklch = converter('oklch');

interface CuloriOklch {
  l?: number;
  c?: number;
  h?: number;
}

function referenceAccuracy(): void {
  console.log('\n=== Item 4: reference accuracy vs culori ===');
  const seed = 0x5eedc0de;
  console.log(`Seed: ${seed} (0x${seed.toString(16)})`);
  const next = mulberry32(seed);
  const samples: string[] = [];
  for (let i = 0; i < 200_000; i += 1) {
    const r = Math.floor(next() * 256);
    const g = Math.floor(next() * 256);
    const b = Math.floor(next() * 256);
    samples.push(`#${HEX_BYTES[r]}${HEX_BYTES[g]}${HEX_BYTES[b]}`);
  }
  for (let channel = 0; channel < 256; channel += 1) {
    samples.push(`#${HEX_BYTES[channel]}${HEX_BYTES[channel]}${HEX_BYTES[channel]}`);
  }

  let maxDL = 0;
  let maxDC = 0;
  let maxDH = 0;
  let hueComparisons = 0;
  let missingCulori = 0;
  let worstL = '';
  let worstC = '';
  let worstH = '';

  for (const hex of samples) {
    const actual = hexToOklch(hex);
    const expected = toCuloriOklch(hex) as CuloriOklch | undefined;
    if (!actual.ok || expected === undefined) {
      missingCulori += 1;
      continue;
    }
    const el = expected.l ?? 0;
    const ec = expected.c ?? 0;
    const eh = expected.h ?? 0;
    const dL = Math.abs(actual.value.l - el);
    const dC = Math.abs(actual.value.c - ec);
    if (dL > maxDL) { maxDL = dL; worstL = hex; }
    if (dC > maxDC) { maxDC = dC; worstC = hex; }
    if (actual.value.c >= 0.01 && ec >= 0.01) {
      hueComparisons += 1;
      const dH = circularHueDelta(actual.value.h, eh);
      if (dH > maxDH) { maxDH = dH; worstH = hex; }
    }
  }
  console.log(`Colors compared: ${samples.length.toLocaleString('en-US')} (200,000 random + 256 grays); missing results: ${missingCulori}`);
  console.log(`max |dL|: ${format(maxDL, 12)} at ${worstL}`);
  console.log(`max |dC|: ${format(maxDC, 12)} at ${worstC}`);
  console.log(`max circular hue diff (c>=0.01 both sides): ${format(maxDH, 9)} deg at ${worstH}; comparisons=${hueComparisons.toLocaleString('en-US')}`);
}

// ---------------------------------------------------------------------------
// Item 5: published reference values.
// ---------------------------------------------------------------------------
const PUBLISHED = [
  { name: 'red', hex: '#FF0000', l: 0.62796, c: 0.25768, h: 29.234 },
  { name: 'green', hex: '#00FF00', l: 0.86644, c: 0.29483, h: 142.495 },
  { name: 'blue', hex: '#0000FF', l: 0.45201, c: 0.31321, h: 264.052 },
  { name: 'yellow', hex: '#FFFF00', l: 0.96798, c: 0.21101, h: 109.769 },
  { name: 'cyan', hex: '#00FFFF', l: 0.90540, c: 0.15455, h: 194.769 },
  { name: 'magenta', hex: '#FF00FF', l: 0.70167, c: 0.32249, h: 328.363 },
  { name: 'white', hex: '#FFFFFF', l: 1, c: 0, h: null },
  { name: 'black', hex: '#000000', l: 0, c: 0, h: null },
] as const;

function publishedReferences(): void {
  console.log('\n=== Item 5: published reference values (tol L/C 0.001, hue 0.1 deg) ===');
  let failures = 0;
  for (const ref of PUBLISHED) {
    const actual = hexToOklch(ref.hex);
    if (!actual.ok) {
      console.log(`${ref.name.padEnd(7)} FAIL (parse failed: ${actual.error.code})`);
      failures += 1;
      continue;
    }
    const a = actual.value;
    const dL = Math.abs(a.l - ref.l);
    const dC = Math.abs(a.c - ref.c);
    let dH = 0;
    let huePass = true;
    if (ref.h !== null) dH = circularHueDelta(a.h, ref.h);
    else huePass = a.h === 0;
    const pass = dL <= 0.001 && dC <= 0.001 && huePass;
    if (!pass) failures += 1;
    const culori = toCuloriOklch(ref.hex) as CuloriOklch | undefined;
    let sideNote = '';
    if (!pass && culori !== undefined) {
      const culoriDL = Math.abs((culori.l ?? 0) - ref.l);
      const culoriDC = Math.abs((culori.c ?? 0) - ref.c);
      const culoriDH = ref.h === null ? 0 : circularHueDelta(culori.h ?? 0, ref.h);
      sideNote = ` | culori L=${format(culori.l ?? 0)} C=${format(culori.c ?? 0)} H=${format(culori.h ?? 0, 3)} (dL=${format(culoriDL, 9)}, dC=${format(culoriDC, 9)}, dH=${format(culoriDH, 6)}) -> ${culoriDL <= dL && culoriDC <= dC && culoriDH <= dH ? 'implementation differs' : 'published value differs'}`;
    }
    console.log(
      `${ref.name.padEnd(7)} ${pass ? 'PASS' : 'FAIL'}  actual L=${format(a.l, 6)} C=${format(a.c, 6)} H=${format(a.h, 3)} | dL=${format(dL, 9)} dC=${format(dC, 9)} dH=${format(dH, 6)}${sideNote}`,
    );
  }
  console.log(`Reference values: ${PUBLISHED.length - failures}/${PUBLISHED.length} PASS`);
}

// ---------------------------------------------------------------------------
// Item 9: performance over 1M colors.
// ---------------------------------------------------------------------------
function performanceRun(): void {
  console.log('\n=== Item 9: performance over 1,000,000 colors ===');
  const count = 1_000_000;
  const hexes: string[] = new Array(count);
  const lchs: OKLCH[] = new Array(count);
  const parsed: ParsedHex[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const r = (i * 73 + 11) & 255;
    const g = (i * 151 + 29) & 255;
    const b = (i * 211 + 47) & 255;
    const hex = `#${HEX_BYTES[r]}${HEX_BYTES[g]}${HEX_BYTES[b]}`;
    hexes[i] = hex;
    const result = hexToOklch(hex);
    if (!result.ok) throw new Error(`perf setup parse failed for ${hex}`);
    lchs[i] = result.value;
    const p = parseHex(hex);
    if (!p.ok) throw new Error(`perf setup parseHex failed for ${hex}`);
    parsed[i] = p.value;
  }

  let sink = 0;
  function warmup(fn: (index: number) => void): void {
    for (let i = 0; i < 100_000; i += 1) fn(i);
  }
  function time(fn: (index: number) => void): number {
    const start = performance.now();
    for (let i = 0; i < count; i += 1) fn(i);
    return performance.now() - start;
  }

  warmup((i) => { sink += hexToOklch(hexes[i] as string).ok ? 1 : 0; });
  const t1 = time((i) => { const r = hexToOklch(hexes[i] as string); sink += r.ok ? r.value.l : 0; });
  console.log(`hexToOklch:    ${format(t1, 1)} ms -> ${Math.round(count / (t1 / 1000)).toLocaleString('en-US')} ops/sec`);

  warmup((i) => { sink += oklchToHex(lchs[i] as OKLCH).length; });
  const t2 = time((i) => { sink += oklchToHex(lchs[i] as OKLCH).length; });
  console.log(`oklchToHex:    ${format(t2, 1)} ms -> ${Math.round(count / (t2 / 1000)).toLocaleString('en-US')} ops/sec`);

  warmup((i) => { sink += analyzePrimary(parsed[i] as ParsedHex).oklch.l; });
  const t3 = time((i) => { sink += analyzePrimary(parsed[i] as ParsedHex).oklch.l; });
  console.log(`analyzePrimary:${format(t3, 1)} ms -> ${Math.round(count / (t3 / 1000)).toLocaleString('en-US')} ops/sec`);

  console.log(`Allocation-heavy hot spots (from source inspection):`);
  console.log('  - hexToOklch -> parseHex creates result/value/rgb objects plus a fresh regex literal per call (Stage 1 mutation-testing fix).');
  console.log('  - srgbToLinear, linearRgbToOklab, oklabToOklch each allocate a fresh object per call (4 objects per hexToOklch).');
  console.log('  - oklchToHex now validates finite/range/gamut, normalizes hue, clamps epsilon noise, then allocates 3 intermediates; toHexByte does toString(16)+padStart per channel.');
  console.log('  - analyzePrimary allocates a linear RGB object, an OKLab object, an OKLCH object, the result object and a fresh rgb copy (no caller aliasing).');
  console.log(`sink=${sink.toFixed(2)}`);
}

exhaustivePass();
hueContinuity();
referenceAccuracy();
publishedReferences();
performanceRun();
