/**
 * Shared Stage 5 fault-injection harness for validateScale.
 *
 * Used by `tests/adaptive-harmony/validate-scale.test.ts` (200 seeded scales)
 * and `scripts/audit/audit-stage5-faults.ts` (2,000 seeded scales, full report).
 */

import { ACHROMATIC_EPSILON } from '../src/core/color-math';
import { ANCHOR_LIGHTNESS, SHADES } from '../src/adaptive-harmony/constants';
import type { Shade } from '../src/adaptive-harmony/constants';
import { validateScale } from '../src/adaptive-harmony/validate-scale';
import type { ScaleIssueCode, ScaleValidationResult } from '../src/adaptive-harmony/validate-scale';
import { oklchToHex } from '../src/core/color-conversion';
import { fitChromaToGamut, maxChromaAt } from '../src/core/gamut-mapping';
import { buildCase, hexByte, mulberry32 } from './audit/audit-stage5-lib';
import type { Case } from './audit/audit-stage5-lib';

export const ALL_CODES: ScaleIssueCode[] = [
  'STRUCTURE_INVALID',
  'ANCHOR_NOT_EXACT',
  'INTENDED_LIGHTNESS_ORDER',
  'HEX_LIGHTNESS_ORDER',
  'DUPLICATE_HEX',
  'OUT_OF_GAMUT',
  'HEX_ROUNDTRIP_DRIFT',
  'NEUTRAL_CHROMA',
  'MIN_LIGHTNESS_STEP',
  'MIN_LIGHTNESS_STEP_FLOOR',
  'STEP_RATIO',
  'HUE_MISMATCH',
  'HUE_DRIFT',
  'ENDPOINT_DEVIATION',
];

export const CODE_SEVERITY: Readonly<Record<ScaleIssueCode, 'error' | 'warning'>> = {
  STRUCTURE_INVALID: 'error',
  ANCHOR_NOT_EXACT: 'error',
  INTENDED_LIGHTNESS_ORDER: 'error',
  HEX_LIGHTNESS_ORDER: 'error',
  DUPLICATE_HEX: 'error',
  OUT_OF_GAMUT: 'error',
  HEX_ROUNDTRIP_DRIFT: 'error',
  NEUTRAL_CHROMA: 'error',
  MIN_LIGHTNESS_STEP: 'warning',
  MIN_LIGHTNESS_STEP_FLOOR: 'error',
  STEP_RATIO: 'warning',
  HUE_MISMATCH: 'error',
  HUE_DRIFT: 'warning',
  ENDPOINT_DEVIATION: 'error',
};

/** Expected exact message for one deterministic case per code (asserted in validate-scale.test.ts). */
export const CODE_MESSAGES: Readonly<Record<ScaleIssueCode, string>> = {
  STRUCTURE_INVALID: 'Scale must be an object.',
  ANCHOR_NOT_EXACT: 'Slot 700 hex must equal the normalized primary hex.',
  INTENDED_LIGHTNESS_ORDER: 'Intended lightness must decrease from shade 200 to 300.',
  HEX_LIGHTNESS_ORDER: 'HEX-derived lightness must decrease from shade 100 to 200.',
  DUPLICATE_HEX: 'Duplicate hex #F5F3FF (also used by shade 50).',
  OUT_OF_GAMUT: 'Intended OKLCH for shade 500 is out of gamut.',
  HEX_ROUNDTRIP_DRIFT: 'HEX round-trip drift for shade 500 exceeds tolerance.',
  NEUTRAL_CHROMA: 'Achromatic scale shade 500 must have c < 0.000001.',
  MIN_LIGHTNESS_STEP:
    'Shades 200 and 300 are only 0.015429 apart in lightness (minimum 0.02), so they may look nearly identical.',
  MIN_LIGHTNESS_STEP_FLOOR: 'Final HEX lightness step between 200 and 300 is below the floor.',
  STEP_RATIO:
    'The largest lightness step, between shades 300 and 400, is 4.1877 times the smallest step (limit 4), so the scale may look uneven.',
  HUE_MISMATCH: 'Intended hue for shade 500 differs from the primary hue.',
  HUE_DRIFT:
    'Shade 500 drifts 10.0 degrees in hue from your primary after rounding to HEX (limit 5).',
  ENDPOINT_DEVIATION: 'Final HEX lightness for shade 50 deviates too far from its anchor.',
};

interface ShadeEntry {
  hex: string;
  oklch: { l: number; c: number; h: number };
}

export interface CorruptionSpec {
  name: string;
  expected: ScaleIssueCode[];
  secondary: ScaleIssueCode[];
  applies: (c: Case) => boolean;
  mutate: (c: Case, rng: () => number) => unknown;
}

export interface FaultRow {
  name: string;
  applicable: number;
  matrix: Map<ScaleIssueCode, number>;
  expectedHit: number;
  anyError: number;
  missed: number;
  spurious: number;
  expected: ScaleIssueCode[];
  secondary: ScaleIssueCode[];
}

export interface FaultRecord {
  primary: string;
  slot: Shade;
  corruption: string;
  baselineCodes: ScaleIssueCode[];
  newCodes: ScaleIssueCode[];
  missed: ScaleIssueCode[];
  spurious: ScaleIssueCode[];
}

function cloneScale(c: Case): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const shade of SHADES) {
    const entry = c.scale[shade];
    out[String(shade)] = { hex: entry.hex, oklch: { ...entry.oklch } };
  }
  return out;
}

function entry(s: Record<string, unknown>, shade: Shade): ShadeEntry {
  return s[String(shade)] as ShadeEntry;
}

function pickShade(rng: () => number, exclude: Shade[] = []): Shade {
  const pool = SHADES.filter((s) => !exclude.includes(s));
  return pool[Math.floor(rng() * pool.length)] as Shade;
}

function pickIndex(rng: () => number, length: number): number {
  return Math.floor(rng() * length);
}

function pickAdjacentPair(rng: () => number, exclude: Shade[] = []): [Shade, Shade] {
  const pool: Array<[Shade, Shade]> = [];
  for (let i = 0; i < SHADES.length - 1; i += 1) {
    const a = SHADES[i] as Shade;
    const b = SHADES[i + 1] as Shade;
    if (!exclude.includes(a) && !exclude.includes(b)) pool.push([a, b]);
  }
  return pool[pickIndex(rng, pool.length)] as [Shade, Shade];
}

function rgbOf(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function hexOf(r: number, g: number, b: number): string {
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

function consistentEntry(from: ShadeEntry, l: number, c?: number, h?: number): ShadeEntry {
  const fitted = fitChromaToGamut({ l, c: c ?? from.oklch.c, h: h ?? from.oklch.h });
  return { hex: oklchToHex(fitted), oklch: fitted };
}

function largeStepPairs(c: Case): Array<[Shade, Shade]> {
  const pool: Array<[Shade, Shade]> = [];
  for (let i = 0; i < SHADES.length - 1; i += 1) {
    const lighter = SHADES[i] as Shade;
    const darker = SHADES[i + 1] as Shade;
    if (lighter === c.slot || darker === c.slot) continue;
    const anchor = ANCHOR_LIGHTNESS[lighter] - ANCHOR_LIGHTNESS[darker];
    if (c.scale[lighter].oklch.l - 5.5 * anchor > 0.02) pool.push([lighter, darker]);
  }
  return pool;
}

const STRUCTURE = ['STRUCTURE_INVALID'] as const;
const COMMON_SECONDARY: ScaleIssueCode[] = [
  'ANCHOR_NOT_EXACT',
  'HEX_LIGHTNESS_ORDER',
  'DUPLICATE_HEX',
  'HEX_ROUNDTRIP_DRIFT',
  'MIN_LIGHTNESS_STEP',
  'MIN_LIGHTNESS_STEP_FLOOR',
  'STEP_RATIO',
  'HUE_MISMATCH',
  'HUE_DRIFT',
  'ENDPOINT_DEVIATION',
];

export const CORRUPTIONS: CorruptionSpec[] = [
  {
    name: 'missing shade key',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      delete s[String(pickShade(rng))];
      return s;
    },
  },
  {
    name: 'extra key',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c) => {
      const s = cloneScale(c);
      s['999'] = s['950'];
      return s;
    },
  },
  {
    name: 'invalid HEX string',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      entry(s, pickShade(rng)).hex = '#ZZZZZZ';
      return s;
    },
  },
  {
    name: 'wrong type for hex',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      (entry(s, pickShade(rng)) as unknown as Record<string, unknown>)['hex'] = 123456;
      return s;
    },
  },
  {
    name: 'NaN in oklch field (random)',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const e = entry(s, pickShade(rng));
      const field = (['l', 'c', 'h'] as const)[pickIndex(rng, 3)] as 'l' | 'c' | 'h';
      e.oklch[field] = Number.NaN;
      return s;
    },
  },
  {
    name: 'Infinity in oklch field (random)',
    expected: [...STRUCTURE],
    secondary: [],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const e = entry(s, pickShade(rng));
      const field = (['l', 'c', 'h'] as const)[pickIndex(rng, 3)] as 'l' | 'c' | 'h';
      e.oklch[field] = rng() < 0.5 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
      return s;
    },
  },
  ...(['l', 'c', 'h'] as const).flatMap((field): CorruptionSpec[] => [
    {
      name: `NaN in oklch.${field}`,
      expected: [...STRUCTURE],
      secondary: [],
      applies: () => true,
      mutate: (c, rng) => {
        const s = cloneScale(c);
        entry(s, pickShade(rng)).oklch[field] = Number.NaN;
        return s;
      },
    },
    {
      name: `Infinity in oklch.${field}`,
      expected: [...STRUCTURE],
      secondary: [],
      applies: () => true,
      mutate: (c, rng) => {
        const s = cloneScale(c);
        entry(s, pickShade(rng)).oklch[field] =
          rng() < 0.5 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
        return s;
      },
    },
  ]),
  {
    name: 'two shades swapped',
    expected: ['INTENDED_LIGHTNESS_ORDER'],
    secondary: COMMON_SECONDARY,
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const i = pickIndex(rng, SHADES.length - 1);
      const a = SHADES[i] as Shade;
      const b = SHADES[i + 1] as Shade;
      const tmp = s[String(a)];
      s[String(a)] = s[String(b)];
      s[String(b)] = tmp;
      return s;
    },
  },
  {
    name: 'two shades same HEX (different case)',
    expected: ['DUPLICATE_HEX'],
    secondary: COMMON_SECONDARY,
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const source = pickShade(rng);
      const target = pickShade(rng, [source]);
      entry(s, target).hex = entry(s, source).hex.toLowerCase();
      return s;
    },
  },
  {
    name: 'slot HEX changed by one code value',
    expected: ['ANCHOR_NOT_EXACT'],
    secondary: COMMON_SECONDARY,
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const [r, g, b] = rgbOf(entry(s, c.slot).hex);
      const channel = pickIndex(rng, 3);
      const current = [r, g, b][channel] as number;
      const delta = current === 0 ? 1 : current === 255 ? -1 : rng() < 0.5 ? -1 : 1;
      const next = [r, g, b];
      next[channel] = current + delta;
      entry(s, c.slot).hex = hexOf(next[0] as number, next[1] as number, next[2] as number);
      return s;
    },
  },
  {
    name: 'slot HEX lowercased',
    expected: ['ANCHOR_NOT_EXACT'],
    secondary: ['HEX_ROUNDTRIP_DRIFT'],
    applies: (c) => /[A-F]/u.test(c.parsed.normalized),
    mutate: (c) => {
      const s = cloneScale(c);
      entry(s, c.slot).hex = entry(s, c.slot).hex.toLowerCase();
      return s;
    },
  },
  {
    name: 'shade pushed out of gamut (intended C raised)',
    expected: ['OUT_OF_GAMUT'],
    secondary: [
      'HEX_ROUNDTRIP_DRIFT',
      'NEUTRAL_CHROMA',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'HUE_DRIFT',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const e = entry(s, pickShade(rng, [c.slot]));
      e.oklch = { ...e.oklch, c: maxChromaAt(e.oklch.l, e.oklch.h) + 0.1 };
      return s;
    },
  },
  {
    name: 'shade intended L equal to neighbor',
    expected: ['INTENDED_LIGHTNESS_ORDER'],
    secondary: [
      'OUT_OF_GAMUT',
      'HEX_ROUNDTRIP_DRIFT',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'ENDPOINT_DEVIATION',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const i = pickIndex(rng, SHADES.length - 1);
      const lighter = SHADES[i] as Shade;
      const darker = SHADES[i + 1] as Shade;
      entry(s, darker).oklch = { ...entry(s, darker).oklch, l: entry(s, lighter).oklch.l };
      return s;
    },
  },
  {
    name: 'shade intended L raised above lighter neighbor',
    expected: ['INTENDED_LIGHTNESS_ORDER'],
    secondary: [
      'OUT_OF_GAMUT',
      'HEX_ROUNDTRIP_DRIFT',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'ENDPOINT_DEVIATION',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const i = pickIndex(rng, SHADES.length - 1);
      const lighter = SHADES[i] as Shade;
      const darker = SHADES[i + 1] as Shade;
      entry(s, darker).oklch = {
        ...entry(s, darker).oklch,
        l: Math.min(1, entry(s, lighter).oklch.l + 0.02),
      };
      return s;
    },
  },
  {
    name: 'final HEX replaced (different L, intended oklch unchanged)',
    expected: ['HEX_ROUNDTRIP_DRIFT'],
    secondary: [
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'HUE_DRIFT',
      'ENDPOINT_DEVIATION',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const shade = pickShade(rng, [c.slot]);
      const e = entry(s, shade);
      const targetL = Math.min(0.99, Math.max(0.01, e.oklch.l + (rng() < 0.5 ? -0.12 : 0.12)));
      e.hex = oklchToHex(fitChromaToGamut({ ...e.oklch, l: targetL }));
      return s;
    },
  },
  {
    name: 'gray primary shade tinted',
    expected: ['NEUTRAL_CHROMA'],
    secondary: COMMON_SECONDARY,
    applies: (c) => c.analysis.isAchromatic,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const shade = pickShade(rng, [c.slot]);
      const e = entry(s, shade);
      s[String(shade)] = consistentEntry(e, e.oklch.l, 0.05, c.analysis.oklch.h);
      return s;
    },
  },
  {
    name: 'shade hue rotated +10 deg in HEX only (c>=0.03)',
    expected: ['HUE_DRIFT'],
    secondary: [
      'HEX_ROUNDTRIP_DRIFT',
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'ENDPOINT_DEVIATION',
    ],
    applies: (c) => SHADES.some((shade) => shade !== c.slot && c.scale[shade].oklch.c >= 0.03),
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const candidates = SHADES.filter(
        (shade) => shade !== c.slot && c.scale[shade].oklch.c >= 0.03,
      );
      const shade = candidates[pickIndex(rng, candidates.length)] as Shade;
      const e = entry(s, shade);
      const rotated = fitChromaToGamut({ l: e.oklch.l, c: e.oklch.c, h: e.oklch.h + 10 });
      e.hex = oklchToHex(rotated);
      return s;
    },
  },
  {
    name: 'intended hue altered (+0.01 deg)',
    expected: ['HUE_MISMATCH'],
    secondary: ['HEX_ROUNDTRIP_DRIFT', 'OUT_OF_GAMUT'],
    applies: (c) =>
      SHADES.some((shade) => shade !== c.slot && c.scale[shade].oklch.c >= ACHROMATIC_EPSILON),
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const candidates = SHADES.filter(
        (shade) => shade !== c.slot && c.scale[shade].oklch.c >= ACHROMATIC_EPSILON,
      );
      const shade = candidates[pickIndex(rng, candidates.length)] as Shade;
      const e = entry(s, shade);
      e.oklch = { ...e.oklch, h: e.oklch.h + 0.01 };
      return s;
    },
  },
  {
    name: 'endpoint lightness moved 0.02',
    expected: ['ENDPOINT_DEVIATION'],
    secondary: [
      'INTENDED_LIGHTNESS_ORDER',
      'HEX_ROUNDTRIP_DRIFT',
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'HUE_DRIFT',
    ],
    applies: (c) => c.slot !== 50 && c.slot !== 950,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const shade: Shade = rng() < 0.5 ? 50 : 950;
      const e = entry(s, shade);
      const shift = shade === 50 ? -0.02 : 0.02;
      const l = Math.min(1, Math.max(0, ANCHOR_LIGHTNESS[shade] + shift));
      s[String(shade)] = consistentEntry(e, l);
      return s;
    },
  },
  {
    name: 'lightness step shrunk below minimum step',
    expected: ['MIN_LIGHTNESS_STEP'],
    secondary: [
      'HEX_ROUNDTRIP_DRIFT',
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'STEP_RATIO',
      'ENDPOINT_DEVIATION',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const [lighter, darker] = pickAdjacentPair(rng, [c.slot]);
      const targetL = entry(s, lighter).oklch.l - 0.015;
      s[String(darker)] = consistentEntry(entry(s, darker), targetL);
      return s;
    },
  },
  {
    name: 'lightness step shrunk below hard floor (0.008)',
    expected: ['MIN_LIGHTNESS_STEP_FLOOR'],
    secondary: [
      'HEX_ROUNDTRIP_DRIFT',
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP',
      'STEP_RATIO',
      'ENDPOINT_DEVIATION',
    ],
    applies: () => true,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const [lighter, darker] = pickAdjacentPair(rng, [c.slot]);
      const targetL = Math.max(0, entry(s, lighter).oklch.l - 0.001);
      s[String(darker)] = consistentEntry(entry(s, darker), targetL);
      return s;
    },
  },
  {
    name: 'one step made much larger than the others',
    expected: ['STEP_RATIO'],
    secondary: [
      'INTENDED_LIGHTNESS_ORDER',
      'HEX_ROUNDTRIP_DRIFT',
      'HEX_LIGHTNESS_ORDER',
      'DUPLICATE_HEX',
      'MIN_LIGHTNESS_STEP',
      'MIN_LIGHTNESS_STEP_FLOOR',
      'HUE_DRIFT',
      'ENDPOINT_DEVIATION',
    ],
    applies: (c) => largeStepPairs(c).length > 0,
    mutate: (c, rng) => {
      const s = cloneScale(c);
      const [lighter, darker] = largeStepPairs(c)[pickIndex(rng, largeStepPairs(c).length)] as [
        Shade,
        Shade,
      ];
      const anchor = ANCHOR_LIGHTNESS[lighter] - ANCHOR_LIGHTNESS[darker];
      const targetL = Math.max(0, entry(s, lighter).oklch.l - 5.5 * anchor);
      s[String(darker)] = consistentEntry(entry(s, darker), targetL);
      return s;
    },
  },
];

export function codeCounts(result: ScaleValidationResult): Map<ScaleIssueCode, number> {
  const counts = new Map<ScaleIssueCode, number>();
  for (const issue of [...result.errors, ...result.warnings]) {
    counts.set(issue.code, (counts.get(issue.code) ?? 0) + 1);
  }
  return counts;
}

export function newCodes(
  validated: ScaleValidationResult,
  baseline: ScaleValidationResult,
): ScaleIssueCode[] {
  const base = codeCounts(baseline);
  const now = codeCounts(validated);
  return ALL_CODES.filter((code) => (now.get(code) ?? 0) > (base.get(code) ?? 0));
}

export function buildPopulation(seed: number, count: number, fixtures: string[]): Case[] {
  const next = mulberry32(seed);
  const cases: Case[] = [];
  for (const primary of fixtures) {
    const c = buildCase(primary);
    if (c) cases.push(c);
  }
  const remaining = count - cases.length;
  const targets = new Map<Shade, number>();
  const perSlot = Math.ceil(remaining / SHADES.length);
  for (const shade of SHADES) targets.set(shade, perSlot);
  let draws = 0;
  while (cases.length < count) {
    draws += 1;
    const hex =
      draws % 10 === 0
        ? (() => {
            const v = Math.floor(next() * 256);
            return `#${hexByte(v)}${hexByte(v)}${hexByte(v)}`;
          })()
        : `#${hexByte(Math.floor(next() * 256))}${hexByte(Math.floor(next() * 256))}${hexByte(Math.floor(next() * 256))}`;
    const c = buildCase(hex);
    if (!c) continue;
    const target = targets.get(c.slot) ?? 0;
    if (target <= 0) continue;
    targets.set(c.slot, target - 1);
    cases.push(c);
  }
  return cases;
}

export function runFaultMatrix(
  seed: number,
  count: number,
  fixtures: string[],
): { population: Case[]; rows: FaultRow[]; records: FaultRecord[] } {
  const rng = mulberry32(seed ^ 0x1b873593);
  const population = buildPopulation(seed, count, fixtures);
  const rows: FaultRow[] = [];
  const records: FaultRecord[] = [];

  for (const spec of CORRUPTIONS) {
    const row: FaultRow = {
      name: spec.name,
      applicable: 0,
      matrix: new Map<ScaleIssueCode, number>(ALL_CODES.map((code) => [code, 0])),
      expectedHit: 0,
      anyError: 0,
      missed: 0,
      spurious: 0,
      expected: spec.expected,
      secondary: spec.secondary,
    };
    rows.push(row);

    for (const c of population) {
      if (!spec.applies(c)) continue;
      const base = validateScale(c.scale, c.parsed, c.analysis, c.slot);
      const corrupted = spec.mutate(c, rng);
      const result = validateScale(corrupted, c.parsed, c.analysis, c.slot);
      const detected = newCodes(result, base);
      const baselineCodes = new Set(codeCounts(base).keys());
      const allowed = new Set<ScaleIssueCode>([...spec.expected, ...spec.secondary]);
      const missed = spec.expected.filter(
        (code) => !detected.includes(code) && !baselineCodes.has(code),
      );
      const baselinePresent = spec.expected.filter((code) => baselineCodes.has(code));
      const spurious = detected.filter((code) => !allowed.has(code));
      row.applicable += 1;
      for (const code of detected) row.matrix.set(code, (row.matrix.get(code) ?? 0) + 1);
      if (missed.length === 0 && baselinePresent.length === 0) row.expectedHit += 1;
      if (result.errors.length > 0) row.anyError += 1;
      if (missed.length > 0) row.missed += 1;
      if (spurious.length > 0) row.spurious += 1;
      records.push({
        primary: c.hex,
        slot: c.slot,
        corruption: spec.name,
        baselineCodes: [...baselineCodes],
        newCodes: detected,
        missed,
        spurious,
      });
    }
  }
  return { population, rows, records };
}
