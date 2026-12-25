/**
 * Stage 4 spike C (final, model A only): stability under input drag. Report only.
 * src/ untouched.
 *
 * Run: pnpm exec tsx scripts/chroma-model-stability.ts
 */

import { performance } from 'node:perf_hooks';

import { analyzePrimary } from '../src/adaptive-harmony/analyze-primary.ts';
import { SHADES } from '../src/adaptive-harmony/constants.ts';
import type { Shade } from '../src/adaptive-harmony/constants.ts';
import { generateShades } from '../src/adaptive-harmony/shade-generation.ts';
import type { ShadeScale } from '../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../src/adaptive-harmony/shade-position.ts';
import { oklabDistance } from '../src/core/color-math.ts';
import { parseHex } from '../src/core/color-parser.ts';

const SEED = 0x5eedc0de;
const RANDOM_COUNT = 50_000;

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
const TINTED_GRAYS = ['#FEFFFF', '#7D8C82', '#F0F7F2', '#0E1310', '#F4EEFF', '#1A1025'] as const;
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

interface Case {
  hex: string;
  slot: Shade;
  scale: ShadeScale;
}
interface Dist {
  count: number;
  min: number;
  max: number;
  values: number[];
}
interface Worst {
  distance: number;
  primaryHex: string;
  perturbedHex: string;
  channel: 'R' | 'G' | 'B';
  delta: 1 | -1;
  slot: Shade;
  shade: Shade;
}
interface Stats {
  sameSlot: Dist;
  slotChanged: Dist;
  sameSlotCount: number;
  slotChangedCount: number;
  worstSameSlot: Worst[];
}

function dist(): Dist {
  return { count: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, values: [] };
}
function add(d: Dist, v: number): void {
  d.count++;
  if (v < d.min) d.min = v;
  if (v > d.max) d.max = v;
  d.values.push(v);
}
function sorted(a: number[]): number[] {
  return [...a].sort((x, y) => x - y);
}
function q(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const i = Math.min(values.length - 1, Math.max(0, Math.ceil(p * values.length) - 1));
  return values[i] as number;
}
function fmt(v: number, d = 6): string {
  return Number.isFinite(v) ? v.toFixed(d) : String(v);
}
function hexByte(v: number): string {
  return v.toString(16).toUpperCase().padStart(2, '0');
}
function hexFromRgb(r: number, g: number, b: number): string {
  return '#' + hexByte(r) + hexByte(g) + hexByte(b);
}

function makeCase(hex: string): Case | undefined {
  const parsed = parseHex(hex);
  if (!parsed.ok) return undefined;
  const analysis = analyzePrimary(parsed.value);
  const slot = getShadePosition(analysis.oklch.l);
  return {
    hex: parsed.value.normalized,
    slot,
    scale: generateShades(parsed.value, analysis, slot),
  };
}

function maxDistance(a: ShadeScale, b: ShadeScale): { distance: number; shade: Shade } {
  let distance = Number.NEGATIVE_INFINITY;
  let shade: Shade = SHADES[0];
  for (const s of SHADES) {
    const d = oklabDistance(a[s].oklch, b[s].oklch);
    if (d > distance) {
      distance = d;
      shade = s;
    }
  }
  return { distance, shade };
}

function perturbations(
  hex: string,
): Array<{ hex: string; channel: 'R' | 'G' | 'B'; delta: 1 | -1 }> {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  const out: Array<{ hex: string; channel: 'R' | 'G' | 'B'; delta: 1 | -1 }> = [];
  const channels: Array<['R' | 'G' | 'B', number]> = [
    ['R', r],
    ['G', g],
    ['B', b],
  ];
  for (const [name, value] of channels) {
    if (value + 1 <= 255)
      out.push({
        hex: hexFromRgb(
          name === 'R' ? value + 1 : r,
          name === 'G' ? value + 1 : g,
          name === 'B' ? value + 1 : b,
        ),
        channel: name,
        delta: 1,
      });
    if (value - 1 >= 0)
      out.push({
        hex: hexFromRgb(
          name === 'R' ? value - 1 : r,
          name === 'G' ? value - 1 : g,
          name === 'B' ? value - 1 : b,
        ),
        channel: name,
        delta: -1,
      });
  }
  return out;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function pushWorst(list: Worst[], item: Worst, limit: number): void {
  list.push(item);
  list.sort((a, b) => b.distance - a.distance || a.primaryHex.localeCompare(b.primaryHex));
  if (list.length > limit) list.length = limit;
}

function runDataset(
  name: string,
  hexes: string[],
): { stats: Stats; elapsedMs: number; perturbations: number } {
  const stats: Stats = {
    sameSlot: dist(),
    slotChanged: dist(),
    sameSlotCount: 0,
    slotChangedCount: 0,
    worstSameSlot: [],
  };
  const started = performance.now();
  let perturbationCount = 0;
  for (const [index, hex] of hexes.entries()) {
    const original = makeCase(hex);
    if (!original) continue;
    for (const p of perturbations(original.hex)) {
      const perturbed = makeCase(p.hex);
      if (!perturbed) continue;
      perturbationCount++;
      const max = maxDistance(original.scale, perturbed.scale);
      if (original.slot === perturbed.slot) {
        stats.sameSlotCount++;
        add(stats.sameSlot, max.distance);
        pushWorst(
          stats.worstSameSlot,
          {
            distance: max.distance,
            primaryHex: original.hex,
            perturbedHex: perturbed.hex,
            channel: p.channel,
            delta: p.delta,
            slot: original.slot,
            shade: max.shade,
          },
          20,
        );
      } else {
        stats.slotChangedCount++;
        add(stats.slotChanged, max.distance);
      }
    }
    const done = index + 1;
    if (done % 10_000 === 0 || done === hexes.length)
      process.stdout.write(
        '  ' +
          name +
          ' progress ' +
          done.toLocaleString('en-US') +
          '/' +
          hexes.length.toLocaleString('en-US') +
          '\n',
      );
  }
  return { stats, elapsedMs: performance.now() - started, perturbations: perturbationCount };
}

function printDist(label: string, d: Dist): void {
  const v = sorted(d.values);
  console.log(
    label +
      ': n=' +
      d.count.toLocaleString('en-US') +
      ' p50=' +
      fmt(q(v, 0.5)) +
      ' p95=' +
      fmt(q(v, 0.95)) +
      ' p99=' +
      fmt(q(v, 0.99)) +
      ' max=' +
      fmt(d.max),
  );
}

function neighborhood(hexes: string[], baseHex: string): void {
  const base = makeCase(baseHex);
  if (!base) throw new Error('Invalid base ' + baseHex);
  console.log(
    '\nNeighborhood around ' +
      baseHex +
      ' (base slot=' +
      base.slot +
      ', ' +
      hexes.length +
      ' colors)',
  );
  console.log('hex        | slot | meanC    | maxDist');
  for (const hex of hexes) {
    const item = makeCase(hex);
    if (!item) continue;
    let sum = 0;
    for (const s of SHADES) sum += item.scale[s].oklch.c;
    const meanC = sum / SHADES.length;
    const md = maxDistance(base.scale, item.scale).distance;
    console.log(
      hex + ' | ' + String(item.slot).padStart(4) + ' | ' + fmt(meanC, 6) + ' | ' + fmt(md, 6),
    );
  }
}

function neighborhoodRange(start: number, end: number): string[] {
  const values: number[] = [];
  for (let value = start; value <= end; value += 1) values.push(value);
  const out: string[] = [];
  for (const r of values)
    for (const g of values) for (const b of values) out.push(hexFromRgb(r, g, b));
  return out;
}

const next = mulberry32(SEED);
const randomHexes = Array.from({ length: RANDOM_COUNT }, () => {
  const r = Math.floor(next() * 256);
  const g = Math.floor(next() * 256);
  const b = Math.floor(next() * 256);
  return hexFromRgb(r, g, b);
});

console.log(
  '=== Stage 4 spike C FINAL: stability under input drag (model A only, src/ untouched) ===',
);
console.log('Seed: ' + SEED + ' (0x' + SEED.toString(16) + ')');
console.log('Random primaries: ' + RANDOM_COUNT.toLocaleString('en-US'));
console.log('Fixtures: ' + FIXTURE_HEXES.length);
console.log('Perturbations: R/G/B +/-1 (skip out of range)');

const started = performance.now();
const randomResult = runDataset('random', randomHexes);
const fixtureResult = runDataset('fixtures', FIXTURE_HEXES);
console.log('\nTotal time: ' + ((performance.now() - started) / 1000).toFixed(1) + 's');

function report(label: string, result: { stats: Stats; perturbations: number }): void {
  console.log('\n' + '='.repeat(78));
  console.log(label + ' (' + result.perturbations.toLocaleString('en-US') + ' perturbations)');
  console.log('='.repeat(78));
  console.log('\nA same-slot max-over-shades OKLab distance');
  printDist('  distribution', result.stats.sameSlot);
  console.log('  count: ' + result.stats.sameSlotCount.toLocaleString('en-US'));
  console.log('\nA slot-changed max-over-shades OKLab distance');
  printDist('  distribution', result.stats.slotChanged);
  console.log('  count: ' + result.stats.slotChangedCount.toLocaleString('en-US'));
  console.log('\nA worst 20 same-slot cases:');
  for (const [i, e] of result.stats.worstSameSlot.entries()) {
    console.log(
      String(i + 1).padStart(2) +
        '. ' +
        e.primaryHex +
        ' (' +
        e.channel +
        (e.delta > 0 ? '+1' : '-1') +
        ' -> ' +
        e.perturbedHex +
        ') slot=' +
        e.slot +
        ' shade=' +
        e.shade +
        ' distance=' +
        fmt(e.distance, 9),
    );
  }
}

report('Dataset 1 - 50,000 seeded random primaries', randomResult);
report('Dataset 2 - fixture set', fixtureResult);

console.log('\n' + '='.repeat(78));
console.log('Neighborhoods');
console.log('='.repeat(78));
neighborhood(neighborhoodRange(0, 4), '#000000');
neighborhood(neighborhoodRange(251, 255), '#FFFFFF');

const rs = sorted(randomResult.stats.sameSlot.values);
const rc = sorted(randomResult.stats.slotChanged.values);
const fs2 = sorted(fixtureResult.stats.sameSlot.values);
const fc = sorted(fixtureResult.stats.slotChanged.values);
console.log('\n' + '='.repeat(78));
console.log('Final table (model A only)');
console.log('='.repeat(78));
console.log('metric                                               |                    A');
console.log('-'.repeat(78));
const row = (m: string, v: string) => console.log(m.padEnd(52) + ' | ' + v.padStart(20));
row('random same-slot count', String(randomResult.stats.sameSlotCount));
row(
  'random same-slot p50/p95/p99/max',
  fmt(q(rs, 0.5)) +
    '/' +
    fmt(q(rs, 0.95)) +
    '/' +
    fmt(q(rs, 0.99)) +
    '/' +
    fmt(randomResult.stats.sameSlot.max),
);
row('random slot-changed count', String(randomResult.stats.slotChangedCount));
row(
  'random slot-changed p50/p95/p99/max',
  fmt(q(rc, 0.5)) +
    '/' +
    fmt(q(rc, 0.95)) +
    '/' +
    fmt(q(rc, 0.99)) +
    '/' +
    fmt(randomResult.stats.slotChanged.max),
);
row('fixtures same-slot count', String(fixtureResult.stats.sameSlotCount));
row(
  'fixtures same-slot p50/p95/p99/max',
  fmt(q(fs2, 0.5)) +
    '/' +
    fmt(q(fs2, 0.95)) +
    '/' +
    fmt(q(fs2, 0.99)) +
    '/' +
    fmt(fixtureResult.stats.sameSlot.max),
);
row('fixtures slot-changed count', String(fixtureResult.stats.slotChangedCount));
row(
  'fixtures slot-changed p50/p95/p99/max',
  fmt(q(fc, 0.5)) +
    '/' +
    fmt(q(fc, 0.95)) +
    '/' +
    fmt(q(fc, 0.99)) +
    '/' +
    fmt(fixtureResult.stats.slotChanged.max),
);
