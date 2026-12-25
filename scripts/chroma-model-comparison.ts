/**
 * Stage 4 spike: model A (current weight curve + gamut fit) vs model B
 * (gamut-relative chroma). Report only: this script never writes to src/.
 *
 * Run: pnpm exec tsx scripts/chroma-model-comparison.ts
 */

import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../src/adaptive-harmony/analyze-primary.ts';
import type { PrimaryAnalysis } from '../src/adaptive-harmony/analyze-primary.ts';
import { adjustChroma } from '../src/adaptive-harmony/chroma-adjustment.ts';
import {
  ANCHOR_LIGHTNESS,
  HUE_DRIFT_MAX,
  SHADES,
  DARK_CHROMA_TRUST_HI,
  DARK_CHROMA_TRUST_LO,
} from '../src/adaptive-harmony/constants.ts';
import type { Shade } from '../src/adaptive-harmony/constants.ts';
import { generateShades } from '../src/adaptive-harmony/shade-generation.ts';
import type { ShadeScale } from '../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../src/adaptive-harmony/shade-position.ts';
import { hexToOklch, oklchToHex } from '../src/core/color-conversion.ts';
import { normalizeHue, oklabDistance } from '../src/core/color-math.ts';
import { parseHex } from '../src/core/color-parser.ts';
import type { ParsedHex } from '../src/core/color-types.ts';
import { fitChromaToGamut, maxChromaAt } from '../src/core/gamut-mapping.ts';

function darkChromaTrust(primaryL: number): number {
  const t = Math.min(
    1,
    Math.max(0, (primaryL - DARK_CHROMA_TRUST_LO) / (DARK_CHROMA_TRUST_HI - DARK_CHROMA_TRUST_LO)),
  );
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------

/** Literal "every 7th RGB value": 0,7,...,252 => 37 per channel => 50,653 colors. */
const STEP = Number(process.env['STAGE4_SPIKE_STEP'] ?? 7);
if (!Number.isInteger(STEP) || STEP < 1 || STEP > 255) {
  throw new Error(`Invalid STAGE4_SPIKE_STEP: ${process.env['STAGE4_SPIKE_STEP']}`);
}
const HEX_BYTES = Array.from({ length: 256 }, (_, index) =>
  index.toString(16).toUpperCase().padStart(2, '0'),
);
const CHANNEL_VALUES = Array.from(
  { length: Math.floor(255 / STEP) + 1 },
  (_, index) => index * STEP,
);
const GRID_TOTAL = CHANNEL_VALUES.length ** 3;

const TAILWIND_500 = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#EAB308',
  '#84CC16',
  '#22C55E',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#D946EF',
  '#EC4899',
  '#F43F5E',
  '#64748B',
  '#6B7280',
  '#71717A',
  '#737373',
  '#78716C',
] as const;
const BRAND = [
  '#6750A4',
  '#635BFF',
  '#1DB954',
  '#1877F2',
  '#4285F4',
  '#FF0000',
  '#00FF00',
  '#0000FF',
  '#FFFF00',
] as const;
/** Tinted grays: the project's chromatic-near-neutral fixtures. */
const TINTED_GRAYS = ['#FEFFFF', '#7D8C82', '#F0F7F2', '#0E1310', '#F4EEFF', '#1A1025'] as const;
/** Pure grays: exact r=g=b values (white and black are added explicitly below). */
const PURE_GRAYS = [
  '#101010',
  '#404040',
  '#5A5A5A',
  '#808080',
  '#A0A0A0',
  '#C0C0C0',
  '#F0F0F0',
] as const;
const REQUIRED = ['#FFFFFF', '#FFFF00', '#000000', '#0000FF'] as const;

const FIXTURE_HEXES = [
  ...new Set([...TAILWIND_500, ...BRAND, ...TINTED_GRAYS, ...PURE_GRAYS, ...REQUIRED]),
] as string[];

// ---------------------------------------------------------------------------
// Inputs and both models
// ---------------------------------------------------------------------------

interface ColorCase {
  hex: string;
  parsed: ParsedHex;
  analysis: PrimaryAnalysis;
  slot: Shade;
}

interface ScaleResult {
  scale: ShadeScale;
  intended: Map<Shade, number>;
  meanChroma: number;
}

function makeCase(hex: string): ColorCase | undefined {
  const parsedResult = parseHex(hex);
  if (!parsedResult.ok) return undefined;
  const parsed = parsedResult.value;
  const analysis = analyzePrimary(parsed);
  return { hex: parsed.normalized, parsed, analysis, slot: getShadePosition(analysis.oklch.l) };
}

/** Mirrors shade-generation.computeLightness; unchanged lightness for both models. */
function computeLightness(primaryL: number, slot: Shade, shade: Shade): number {
  const end: 50 | 950 = shade < slot ? 50 : 950;
  const denominator = ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot];
  const k = (ANCHOR_LIGHTNESS[end] - primaryL) / denominator;
  return primaryL + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k;
}

function anchorEntry(parsed: ParsedHex, analysis: PrimaryAnalysis): ShadeScale[Shade] {
  return Object.freeze({
    hex: parsed.normalized,
    oklch: Object.freeze({ ...analysis.oklch }),
  });
}

/** Model A: current weight ratio, capped at 1.5, then gamut fit. */
function generateA(input: ColorCase): ScaleResult {
  const { parsed, analysis, slot } = input;
  const scale = generateShades(parsed, analysis, slot);
  const intended = new Map<Shade, number>();
  let sum = 0;
  for (const shade of SHADES) {
    const c = adjustChroma(
      analysis.oklch.c * darkChromaTrust(analysis.oklch.l),
      slot,
      shade,
      analysis.isAchromatic,
    );
    intended.set(shade, c);
    sum += scale[shade].oklch.c;
  }
  return { scale, intended, meanChroma: sum / SHADES.length };
}

/**
 * Model B: s_p = min(1, C_p / maxChromaAt(L_p,h)); every non-slot shade gets
 * s_p * maxChromaAt(L_s,h). Same anchor rescale, same hue, exact primary HEX,
 * achromatic primaries give 0 off-slot, and a fit safety step is retained.
 */
function generateB(input: ColorCase): ScaleResult {
  const { parsed, analysis, slot } = input;
  const { l: primaryL, c: primaryC, h: primaryH } = analysis.oklch;
  const maxAtPrimary = maxChromaAt(primaryL, primaryH);
  const saturation =
    analysis.isAchromatic || !(maxAtPrimary > 0) ? 0 : Math.min(1, primaryC / maxAtPrimary);

  const scale = {} as ShadeScale;
  const intended = new Map<Shade, number>();
  let sum = 0;

  for (const shade of SHADES) {
    if (shade === slot) {
      scale[shade] = anchorEntry(parsed, analysis);
      intended.set(shade, primaryC);
      sum += primaryC;
      continue;
    }
    const l = computeLightness(primaryL, slot, shade);
    const c = saturation * maxChromaAt(l, primaryH);
    intended.set(shade, c);
    const fitted = fitChromaToGamut({ l, c, h: primaryH });
    scale[shade] = Object.freeze({
      hex: oklchToHex(fitted),
      oklch: Object.freeze(fitted),
    });
    sum += fitted.c;
  }

  return { scale, intended, meanChroma: sum / SHADES.length };
}

// ---------------------------------------------------------------------------
// Metric accumulators
// ---------------------------------------------------------------------------

interface Dist {
  count: number;
  sum: number;
  min: number;
  max: number;
  values: number[];
}

interface ModelStats {
  clipCount: Map<Shade, number>;
  clipRatio: Map<Shade, Dist>;
  maxJump: Dist;
  peakCounts: Map<number, number>;
  multiPeak: number;
  vividness: Map<Shade, Dist>;
  hueDrift: Map<Shade, Dist>;
  hueOverLimit: Map<Shade, number>;
  check7: Dist;
  stepRatio: Dist;
  totalShadeOutputs: number;
}

interface Comparison {
  hex: string;
  slot: Shade;
  meanA: number;
  meanB: number;
  scaleA: string[];
  scaleB: string[];
  chromaA: number[];
  chromaB: number[];
}

interface Preview {
  hex: string;
  slot: Shade;
  a: string[];
  b: string[];
}

function newDist(): Dist {
  return {
    count: 0,
    sum: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    values: [],
  };
}

function add(dist: Dist, value: number): void {
  dist.count += 1;
  dist.sum += value;
  if (value < dist.min) dist.min = value;
  if (value > dist.max) dist.max = value;
  dist.values.push(value);
}

function newStats(): ModelStats {
  return {
    clipCount: new Map(SHADES.map((shade) => [shade, 0])),
    clipRatio: new Map(SHADES.map((shade) => [shade, newDist()])),
    maxJump: newDist(),
    peakCounts: new Map(),
    multiPeak: 0,
    vividness: new Map(SHADES.map((shade) => [shade, newDist()])),
    hueDrift: new Map(SHADES.map((shade) => [shade, newDist()])),
    hueOverLimit: new Map(SHADES.map((shade) => [shade, 0])),
    check7: newDist(),
    stepRatio: newDist(),
    totalShadeOutputs: 0,
  };
}

function hueDistance(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

const VIVID_SHADES = [400, 500, 600] as const;

/** Accumulate every requested metric for one model's scale. */
function record(input: ColorCase, result: ScaleResult, stats: ModelStats): void {
  const { analysis, slot } = input;
  const { scale, intended } = result;
  stats.totalShadeOutputs += SHADES.length - 1;

  const chromas = SHADES.map((shade) => scale[shade].oklch.c);

  let maxJump = 0;
  for (let index = 1; index < chromas.length; index += 1) {
    maxJump = Math.max(
      maxJump,
      Math.abs((chromas[index] as number) - (chromas[index - 1] as number)),
    );
  }
  add(stats.maxJump, maxJump);

  let peaks = 0;
  for (let index = 1; index < chromas.length - 1; index += 1) {
    const here = chromas[index] as number;
    const before = chromas[index - 1] as number;
    const after = chromas[index + 1] as number;
    if (here > before + 1e-12 && here > after + 1e-12) peaks += 1;
  }
  stats.peakCounts.set(peaks, (stats.peakCounts.get(peaks) ?? 0) + 1);
  if (peaks > 1) stats.multiPeak += 1;

  if (!analysis.isAchromatic && analysis.oklch.c > 0) {
    for (const shade of VIVID_SHADES) {
      add(stats.vividness.get(shade) as Dist, scale[shade].oklch.c / analysis.oklch.c);
    }
  }

  for (const shade of SHADES) {
    const entry = scale[shade];
    const back = hexToOklch(entry.hex);
    if (back.ok) {
      add(stats.check7, oklabDistance(entry.oklch, back.value));
      if (shade !== slot && !analysis.isAchromatic && entry.oklch.c >= 0.03) {
        const drift = hueDistance(back.value.h, analysis.oklch.h);
        add(stats.hueDrift.get(shade) as Dist, drift);
        if (drift > HUE_DRIFT_MAX) {
          stats.hueOverLimit.set(shade, (stats.hueOverLimit.get(shade) ?? 0) + 1);
        }
      }
    }

    if (shade !== slot) {
      const wanted = intended.get(shade) as number;
      const fitted = entry.oklch.c;
      if (fitted < wanted - 1e-12) {
        stats.clipCount.set(shade, (stats.clipCount.get(shade) ?? 0) + 1);
        add(stats.clipRatio.get(shade) as Dist, wanted > 0 ? fitted / wanted : 1);
      }
    }
  }

  const steps: number[] = [];
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = SHADES[index - 1] as Shade;
    const curr = SHADES[index] as Shade;
    const anchorStep = ANCHOR_LIGHTNESS[prev] - ANCHOR_LIGHTNESS[curr];
    steps.push(oklabDistance(scale[prev].oklch, scale[curr].oklch) / anchorStep);
  }
  const positive = steps.filter((value) => value > 0);
  if (positive.length > 0) {
    add(stats.stepRatio, Math.max(...positive) / Math.min(...positive));
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmt(value: number, digits = 6): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function sorted(dist: Dist): number[] {
  return [...dist.values].sort((a, b) => a - b);
}

function quantile(values: number[], fraction: number): number {
  if (values.length === 0) return Number.NaN;
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(fraction * values.length) - 1));
  return values[index] as number;
}

function p50(dist: Dist): number {
  return quantile(sorted(dist), 0.5);
}

function p95(dist: Dist): number {
  return quantile(sorted(dist), 0.95);
}

function medianText(dist: Dist): string {
  return dist.count === 0 ? '     n/a' : fmt(p50(dist)).padStart(8);
}

function comma(value: number): string {
  return value.toLocaleString('en-US');
}

function distLine(label: string, dist: Dist, digits = 6): string {
  if (dist.count === 0) return `${label}: no samples`;
  return (
    `${label}: n=${comma(dist.count)} min=${fmt(dist.min, digits)} ` +
    `median=${fmt(p50(dist), digits)} p95=${fmt(p95(dist), digits)} ` +
    `max=${fmt(dist.max, digits)}`
  );
}

// ---------------------------------------------------------------------------
// Report tables
// ---------------------------------------------------------------------------

interface DatasetReport {
  label: string;
  colorCount: number;
  a: ModelStats;
  b: ModelStats;
}

function printDataset(report: DatasetReport): void {
  const { label, colorCount, a, b } = report;
  const nonSlot = colorCount * (SHADES.length - 1);

  console.log(`\n${'='.repeat(78)}`);
  console.log(
    `${label} (${comma(colorCount)} primaries, ${comma(nonSlot)} non-slot shade outputs)`,
  );
  console.log('='.repeat(78));

  console.log('\nM1  clipped-shade share and median fitted/intended (clipped only)');
  console.log('shade |    A share | A median |    B share | B median');
  for (const shade of SHADES) {
    const aCount = a.clipCount.get(shade) as number;
    const bCount = b.clipCount.get(shade) as number;
    console.log(
      `${String(shade).padStart(5)} | ${(aCount / nonSlot).toFixed(6).padStart(10)} | ` +
        `${medianText(a.clipRatio.get(shade) as Dist)} | ` +
        `${(bCount / nonSlot).toFixed(6).padStart(10)} | ${medianText(b.clipRatio.get(shade) as Dist)}`,
    );
  }

  console.log('\nM2  chroma curve (absolute adjacent jump in OKLCH chroma; strict interior peaks)');
  console.log(
    `max adjacent jump: A median=${fmt(p50(a.maxJump))} p95=${fmt(p95(a.maxJump))} max=${fmt(a.maxJump.max)} | ` +
      `B median=${fmt(p50(b.maxJump))} p95=${fmt(p95(b.maxJump))} max=${fmt(b.maxJump.max)}`,
  );
  console.log(
    `scales with >1 local maximum: A ${comma(a.multiPeak)}/${comma(colorCount)} ` +
      `(${(a.multiPeak / colorCount).toFixed(6)}) | B ${comma(b.multiPeak)}/${comma(colorCount)} ` +
      `(${(b.multiPeak / colorCount).toFixed(6)})`,
  );
  const peakShades = [...new Set([...a.peakCounts.keys(), ...b.peakCounts.keys()])].sort(
    (x, y) => x - y,
  );
  console.log('peak-count histogram (peaks: A scales / B scales):');
  for (const peaks of peakShades) {
    console.log(
      `  ${peaks}: ${comma(a.peakCounts.get(peaks) ?? 0)} / ${comma(b.peakCounts.get(peaks) ?? 0)}`,
    );
  }

  console.log('\nM3  mid-shade vividness, median C(shade)/C(primary) (chromatic primaries only)');
  const vividN = (a.vividness.get(500) as Dist).count;
  console.log(`shade |    A median |    B median | n (each model)`);
  for (const shade of VIVID_SHADES) {
    console.log(
      `${String(shade).padStart(5)} | ${fmt(p50(a.vividness.get(shade) as Dist)).padStart(11)} | ` +
        `${fmt(p50(b.vividness.get(shade) as Dist)).padStart(11)} | ${comma(vividN)}`,
    );
  }

  console.log('\nM4  hue drift after HEX rounding, primary C(exit) filter >= 0.03, slot excluded');
  console.log(
    'shade | A median |   A p95 |   A max | A >3deg | B median |   B p95 |   B max | B >3deg | n A / n B',
  );
  for (const shade of SHADES) {
    const ad = a.hueDrift.get(shade) as Dist;
    const bd = b.hueDrift.get(shade) as Dist;
    console.log(
      `${String(shade).padStart(5)} | ` +
        `${fmt(p50(ad)).padStart(8)} | ${fmt(p95(ad)).padStart(7)} | ${fmt(ad.max).padStart(7)} | ` +
        `${comma(a.hueOverLimit.get(shade) ?? 0).padStart(7)} | ` +
        `${fmt(p50(bd)).padStart(8)} | ${fmt(p95(bd)).padStart(7)} | ${fmt(bd.max).padStart(7)} | ` +
        `${comma(b.hueOverLimit.get(shade) ?? 0).padStart(7)} | ${comma(ad.count)} / ${comma(bd.count)}`,
    );
  }

  console.log('\nM5  check 7 OKLab round-trip distance (all 11 shades)');
  console.log(`  A: ${distLine('max/median', a.check7, 9)}`);
  console.log(`  B: ${distLine('max/median', b.check7, 9)}`);

  console.log('\nM6  normalized adjacent step ratio: max/min per scale, then distribution');
  console.log(`  A: ${distLine('ratio', a.stepRatio)}`);
  console.log(`  B: ${distLine('ratio', b.stepRatio)}`);
}

// ---------------------------------------------------------------------------
// Model B top-20 mean-chroma differences
// ---------------------------------------------------------------------------

function printTop20(comparisons: Comparison[]): void {
  const ranked = [...comparisons]
    .map((entry) => ({
      ...entry,
      delta: entry.meanB - entry.meanA,
      absDelta: Math.abs(entry.meanB - entry.meanA),
    }))
    .sort((x, y) => y.absDelta - x.absDelta || x.hex.localeCompare(y.hex))
    .slice(0, 20);

  console.log('\n' + '='.repeat(78));
  console.log('M7  model B vs model A: 20 largest absolute mean-chroma differences');
  console.log('='.repeat(78));
  for (const [index, entry] of ranked.entries()) {
    console.log(
      `${String(index + 1).padStart(2)}. ${entry.hex} slot=${entry.slot} ` +
        `meanC A=${fmt(entry.meanA)} B=${fmt(entry.meanB)} delta(B-A)=${fmt(entry.delta)} |delta|=${fmt(entry.absDelta)}`,
    );
    console.log(
      `    A hexes: ${SHADES.map((shade, i) => `${shade}:${entry.scaleA[i]}`).join(' ')}`,
    );
    console.log(
      `    B hexes: ${SHADES.map((shade, i) => `${shade}:${entry.scaleB[i]}`).join(' ')}`,
    );
    console.log(`    A chroma: [${entry.chromaA.map((c) => fmt(c, 4)).join(', ')}]`);
    console.log(`    B chroma: [${entry.chromaB.map((c) => fmt(c, 4)).join(', ')}]`);
  }
}

// ---------------------------------------------------------------------------
// Standalone preview HTML (light/dark toggle, no external assets)
// ---------------------------------------------------------------------------

function writePreview(previews: Preview[]): void {
  const data = JSON.stringify(previews);
  const html = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chroma model comparison: A vs B</title>
<style>
  :root { color-scheme: light; --bg:#f5f5f5; --panel:#ffffff; --text:#18181b; --muted:#52525b; --line:#d4d4d8; }
  html[data-theme="dark"] { color-scheme: dark; --bg:#09090b; --panel:#18181b; --text:#fafafa; --muted:#a1a1aa; --line:#3f3f46; }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif; }
  header { position:sticky; top:0; z-index:2; display:flex; align-items:center; gap:16px; padding:12px 20px; background:var(--panel); border-bottom:1px solid var(--line); }
  header h1 { font-size:16px; margin:0; font-weight:650; }
  button { font:inherit; padding:6px 12px; border-radius:6px; border:1px solid var(--line); background:var(--bg); color:var(--text); cursor:pointer; }
  main { padding:16px 20px 40px; max-width:1400px; margin:0 auto; }
  .group { margin:0 0 22px; padding:12px; background:var(--panel); border:1px solid var(--line); border-radius:10px; }
  .group h2 { font-size:14px; margin:0 0 10px; font-weight:650; }
  .group h2 span { font-weight:400; color:var(--muted); }
  .strip-label { font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin:8px 0 4px; }
  .strip { display:grid; grid-template-columns:repeat(11,minmax(0,1fr)); gap:4px; }
  .swatch { position:relative; border-radius:5px; min-height:58px; padding:5px 4px; display:flex; flex-direction:column; justify-content:space-between; border:1px solid rgba(127,127,127,.35); overflow:hidden; }
  .swatch .hex { font:11px/1.1 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:600; }
  .swatch .shade { font:10px/1 ui-monospace,SFMono-Regular,Menlo,monospace; opacity:.85; }
  .swatch.is-slot { outline:2px solid currentColor; outline-offset:-3px; }
  @media (max-width:760px) { .strip { grid-template-columns:repeat(6,minmax(0,1fr)); } }
</style>
</head>
<body>
<header>
  <h1>Chroma model comparison — ${comma(previews.length)} primaries</h1>
  <button id="theme" type="button">Toggle light / dark background</button>
</header>
<main id="root"></main>
<script>
const DATA = ${data};
const SHADES = [50,100,200,300,400,500,600,700,800,900,950];
function ink(hex) {
  const r = parseInt(hex.slice(1,3),16) / 255;
  const g = parseInt(hex.slice(3,5),16) / 255;
  const b = parseInt(hex.slice(5,7),16) / 255;
  const lum = 0.2126*r + 0.7152*g + 0.0722*b;
  return lum > 0.55 ? '#101010' : '#ffffff';
}
function strip(label, hexes, slot) {
  const parts = ['<div class="strip-label">' + label + '</div><div class="strip">'];
  for (let i=0;i<SHADES.length;i++) {
    const hex = hexes[i];
    const isSlot = SHADES[i] === slot;
    parts.push('<div class="swatch' + (isSlot ? ' is-slot' : '') + '" style="background:' + hex + ';color:' + ink(hex) + '">' +
      '<span class="shade">' + SHADES[i] + (isSlot ? ' slot' : '') + '</span>' +
      '<span class="hex">' + hex + '</span></div>');
  }
  parts.push('</div>');
  return parts.join('');
}
document.getElementById('root').innerHTML = DATA.map(function (item) {
  return '<section class="group"><h2>' + item.hex + ' <span>— slot ' + item.slot + '</span></h2>' +
    strip('A · current weights + gamut fit', item.a, item.slot) +
    strip('B · gamut-relative chroma', item.b, item.slot) + '</section>';
}).join('');
document.getElementById('theme').addEventListener('click', function () {
  const el = document.documentElement;
  el.dataset.theme = el.dataset.theme === 'light' ? 'dark' : 'light';
});
</script>
</body>
</html>
`;
  writeFileSync(new URL('./preview-compare.html', import.meta.url), html);
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

const started = performance.now();
const gridStatsA = newStats();
const gridStatsB = newStats();
const fixtureStatsA = newStats();
const fixtureStatsB = newStats();
const comparisons: Comparison[] = [];
const previews: Preview[] = [];
const previewSeen = new Set<string>();

const PREVIEW_FIXTURES = new Set([
  '#FFFFFF',
  '#FFFF00',
  '#000000',
  '#0000FF',
  '#6750A4',
  '#EF4444',
  '#10B981',
  '#3B82F6',
  '#F0F7F2',
  '#7D8C82',
  '#808080',
  '#F4EEFF',
]);
const PREVIEW_STRIDE = Math.max(1, Math.floor(GRID_TOTAL / 28));
const PREVIEW_GRID_TARGET = 28;
let gridPreviewCount = 0;

function maybePreview(
  input: ColorCase,
  resultA: ScaleResult,
  resultB: ScaleResult,
  isFixture: boolean,
  gridIndex: number,
): void {
  const wanted = isFixture
    ? PREVIEW_FIXTURES.has(input.hex)
    : gridPreviewCount < PREVIEW_GRID_TARGET && gridIndex % PREVIEW_STRIDE === 0;
  if (!wanted || previews.length >= 40 || previewSeen.has(input.hex)) return;
  previewSeen.add(input.hex);
  if (!isFixture) gridPreviewCount += 1;
  previews.push({
    hex: input.hex,
    slot: input.slot,
    a: SHADES.map((shade) => resultA.scale[shade].hex),
    b: SHADES.map((shade) => resultB.scale[shade].hex),
  });
}

function processCase(input: ColorCase, isFixture: boolean, gridIndex: number): void {
  const resultA = generateA(input);
  const resultB = generateB(input);
  const targetA = isFixture ? fixtureStatsA : gridStatsA;
  const targetB = isFixture ? fixtureStatsB : gridStatsB;
  record(input, resultA, targetA);
  record(input, resultB, targetB);
  comparisons.push({
    hex: input.hex,
    slot: input.slot,
    meanA: resultA.meanChroma,
    meanB: resultB.meanChroma,
    scaleA: SHADES.map((shade) => resultA.scale[shade].hex),
    scaleB: SHADES.map((shade) => resultB.scale[shade].hex),
    chromaA: SHADES.map((shade) => resultA.scale[shade].oklch.c),
    chromaB: SHADES.map((shade) => resultB.scale[shade].oklch.c),
  });
  maybePreview(input, resultA, resultB, isFixture, gridIndex);
}

console.log('=== Stage 4 spike: chroma model comparison (report only, src/ untouched) ===');
console.log(
  `Grid: every ${STEP}th channel value 0..255 => ${CHANNEL_VALUES.length} per channel => ${comma(GRID_TOTAL)} colors`,
);
console.log(
  `Fixtures: ${FIXTURE_HEXES.length} unique colors (Tailwind 500, brand, tinted grays, pure grays, white/yellow/black/blue)`,
);

let index = 0;
const progressEvery = Math.max(1, Math.floor(GRID_TOTAL / 10));
for (const r of CHANNEL_VALUES) {
  const rh = HEX_BYTES[r] as string;
  for (const g of CHANNEL_VALUES) {
    const gh = HEX_BYTES[g] as string;
    for (const b of CHANNEL_VALUES) {
      const bh = HEX_BYTES[b] as string;
      const input = makeCase(`#${rh}${gh}${bh}`);
      if (input) processCase(input, false, index);
      index += 1;
      if (index % progressEvery === 0 || index === GRID_TOTAL) {
        process.stdout.write(
          `  grid progress ${comma(index)}/${comma(GRID_TOTAL)} elapsed=${((performance.now() - started) / 1000).toFixed(1)}s\n`,
        );
      }
    }
  }
}

for (const hex of FIXTURE_HEXES) {
  const input = makeCase(hex);
  if (input) processCase(input, true, -1);
}

const elapsed = (performance.now() - started) / 1000;
console.log(`\nTotal compute time: ${elapsed.toFixed(1)}s`);

printDataset({
  label: 'Dataset 1 - RGB grid',
  colorCount: GRID_TOTAL,
  a: gridStatsA,
  b: gridStatsB,
});
printDataset({
  label: 'Dataset 2 - fixtures',
  colorCount: FIXTURE_HEXES.length,
  a: fixtureStatsA,
  b: fixtureStatsB,
});
printTop20(comparisons);

writePreview(previews);
console.log(
  `\nPreview written to scripts/preview-compare.html (${previews.length} primaries, A above B). Not opened.`,
);

console.log('\n' + '='.repeat(78));
console.log('Observations');
console.log('='.repeat(78));
for (const [label, colorCount, a, b] of [
  ['grid', GRID_TOTAL, gridStatsA, gridStatsB],
  ['fixtures', FIXTURE_HEXES.length, fixtureStatsA, fixtureStatsB],
] as const) {
  const aClipped = SHADES.reduce((sum, shade) => sum + (a.clipCount.get(shade) as number), 0);
  const bClipped = SHADES.reduce((sum, shade) => sum + (b.clipCount.get(shade) as number), 0);
  console.log(
    `${label}: clip share (clipped non-slot outputs / total non-slot outputs, per-shade denominators summed) A=${(aClipped / a.totalShadeOutputs).toFixed(6)} B=${(bClipped / b.totalShadeOutputs).toFixed(6)}; ` +
      `multi-peak share A=${(a.multiPeak / colorCount).toFixed(6)} B=${(b.multiPeak / colorCount).toFixed(6)}; ` +
      `median max-jump A=${fmt(p50(a.maxJump))} B=${fmt(p50(b.maxJump))}`,
  );
  console.log(
    `  vividness 500 A=${fmt(p50(a.vividness.get(500) as Dist))} B=${fmt(p50(b.vividness.get(500) as Dist))}; ` +
      `600 A=${fmt(p50(a.vividness.get(600) as Dist))} B=${fmt(p50(b.vividness.get(600) as Dist))}; ` +
      `400 A=${fmt(p50(a.vividness.get(400) as Dist))} B=${fmt(p50(b.vividness.get(400) as Dist))}`,
  );
  console.log(
    `  check7 max A=${fmt(a.check7.max, 9)} B=${fmt(b.check7.max, 9)}; ` +
      `step-ratio median A=${fmt(p50(a.stepRatio))} B=${fmt(p50(b.stepRatio))}`,
  );
}
