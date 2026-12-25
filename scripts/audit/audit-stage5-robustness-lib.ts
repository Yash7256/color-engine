import { SHADES } from '../../src/adaptive-harmony/constants';
import type { Shade } from '../../src/adaptive-harmony/constants';
import { validateScale } from '../../src/adaptive-harmony/validate-scale';
import type { ScaleValidationResult } from '../../src/adaptive-harmony/validate-scale';
import { buildCase, hexByte, mulberry32 } from './audit-stage5-lib';
import type { Case } from './audit-stage5-lib';

export const MALFORMED_KINDS = [
  'null',
  'undefined',
  'number',
  'NaN',
  'Infinity',
  'boolean',
  'symbol',
  'bigint',
  'function',
  'string',
  'huge-string',
  'array',
  'nested-object',
  'frozen',
  'sealed',
  'null-prototype',
  'throwing-getter',
] as const;

export type MalformedKind = (typeof MALFORMED_KINDS)[number];

export interface RobustnessOutcome {
  exception?: string | undefined;
  shapeError?: string | undefined;
  mutationDetected?: boolean | undefined;
  nondeterministic?: boolean | undefined;
  structureMissed?: boolean | undefined;
  structuralScale: boolean;
  scaleKind?: MalformedKind | undefined;
  parsedKind?: MalformedKind | undefined;
  analysisKind?: MalformedKind | undefined;
  slotKind?: MalformedKind | undefined;
  primary: string;
  slot: Shade;
}

export interface RobustnessStats {
  iterations: number;
  scaleKinds: Map<string, number>;
  parsedKinds: Map<string, number>;
  analysisKinds: Map<string, number>;
  slotKinds: Map<string, number>;
  structuralScaleCases: number;
  exceptions: number;
  shapeErrors: number;
  mutations: number;
  nondeterministic: number;
  structureMisses: number;
  examples: RobustnessOutcome[];
}

export function createStats(): RobustnessStats {
  return {
    iterations: 0,
    scaleKinds: new Map(),
    parsedKinds: new Map(),
    analysisKinds: new Map(),
    slotKinds: new Map(),
    structuralScaleCases: 0,
    exceptions: 0,
    shapeErrors: 0,
    mutations: 0,
    nondeterministic: 0,
    structureMisses: 0,
    examples: [],
  };
}

/** Deterministic, exception-safe structural snapshot used to detect mutation. */
export function snapshot(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') {
    return value.length > 64 ? `str(${value.length}:${value.slice(0, 16)})` : `str(${value})`;
  }
  if (typeof value === 'number') return `num(${Object.is(value, -0) ? '-0' : String(value)})`;
  if (typeof value === 'bigint') return `bigint(${String(value)})`;
  if (typeof value === 'symbol') return `symbol(${String(value)})`;
  if (typeof value === 'function') return 'function';
  if (depth > 5) return 'deep';
  if (Array.isArray(value)) {
    return `[${value.slice(0, 16).map((v) => snapshot(v, depth + 1)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  let keys: string[];
  try {
    keys = Object.keys(record).sort();
  } catch {
    return 'opaque-object';
  }
  return `{${keys.map((k) => {
    try {
      return `${k}:${snapshot(record[k], depth + 1)}`;
    } catch {
      return `${k}:<throwing-getter>`;
    }
  }).join(',')}}`;
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

const HUGE_STRING = 'A'.repeat(100_000) + '#000000';
const RANDOM_STRINGS = ['', '#', 'scale', '#ZZZZZZ', '50', 'oklch', '\u0000', 'ï»¿#6750A4'];

function randomScalar(rng: () => number): unknown {
  return pick(rng, [null, undefined, 0, 1, -1, Number.NaN, Number.POSITIVE_INFINITY, true, false, 42, 1e308]);
}

function cloneValidScale(c: Case): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const shade of SHADES) {
    const e = c.scale[shade];
    out[String(shade)] = { hex: e.hex, oklch: { ...e.oklch } };
  }
  return out;
}

function makeMalformed(rng: () => number, kind: MalformedKind, arg: 'scale' | 'parsed' | 'analysis' | 'slot', c: Case): { value: unknown; structural: boolean } {
  const base =
    arg === 'scale'
      ? cloneValidScale(c)
      : arg === 'parsed'
        ? { ...c.parsed, rgb: { ...c.parsed.rgb } }
        : arg === 'analysis'
          ? { ...c.analysis, oklch: { ...c.analysis.oklch } }
          : c.slot;

  const result = (value: unknown, structural = true): { value: unknown; structural: boolean } => ({
    value,
    structural: arg === 'scale' && structural,
  });

  switch (kind) {
    case 'null': return result(null);
    case 'undefined': return result(undefined);
    case 'number': return result(pick(rng, [0, 1, -1, 3.14, 1e20]));
    case 'NaN': return result(Number.NaN);
    case 'Infinity': return result(pick(rng, [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]));
    case 'boolean': return result(rng() < 0.5);
    case 'symbol': return result(Symbol('bad'));
    case 'bigint': return result(BigInt(Math.floor(rng() * 1000)));
    case 'function': return result(() => 'bad');
    case 'string': return result(pick(rng, RANDOM_STRINGS));
    case 'huge-string': return result(HUGE_STRING);
    case 'array': return result([base, randomScalar(rng), pick(rng, [50, '50', null])]);
    case 'nested-object': {
      const nested: Record<string, unknown> = { inner: { deep: randomScalar(rng) }, value: base };
      const key = pick(rng, ['50', '500', 'hex', 'oklch', 'l', 'c', 'h', 'normalized', 'isAchromatic', 'rgb']);
      nested[key] = pick(rng, [randomScalar(rng), { nested: [randomScalar(rng)] }, HUGE_STRING]);
      return result(nested);
    }
    case 'frozen': {
      let value: unknown = base;
      let broken = false;
      if (arg === 'scale' && rng() < 0.5) {
        const draft = cloneValidScale(c);
        const shade = SHADES[Math.floor(rng() * SHADES.length)] as Shade;
        (draft[String(shade)] as Record<string, unknown>)['hex'] = pick(rng, ['#GGGGGG', 123, null]);
        value = draft;
        broken = true;
      }
      return result(typeof value === 'object' && value !== null ? Object.freeze(value) : Object.freeze({ value }), broken);
    }
    case 'sealed': {
      let value: unknown = base;
      let broken = false;
      if (arg === 'scale' && rng() < 0.5) {
        const draft = cloneValidScale(c);
        const shade = SHADES[Math.floor(rng() * SHADES.length)] as Shade;
        delete draft[String(shade)];
        value = draft;
        broken = true;
      }
      return result(typeof value === 'object' && value !== null ? Object.seal(value) : Object.seal({ value }), broken);
    }
    case 'null-prototype': {
      const obj = Object.create(null) as Record<string, unknown>;
      const broken = true;
      if (arg === 'scale' && rng() < 0.7) {
        const valid = cloneValidScale(c);
        for (const shade of SHADES) obj[String(shade)] = valid[String(shade)];
        if (rng() < 0.5) delete obj[String(pick(rng, SHADES))];
        else obj['extra'] = 1;
      } else {
        obj['unexpected'] = HUGE_STRING;
      }
      return result(obj, broken);
    }
    case 'throwing-getter': {
      const getter = (): never => {
        throw new Error('injected throwing getter');
      };
      if (arg === 'scale') {
        const target = rng();
        if (target < 0.4) {
          const obj = cloneValidScale(c);
          Object.defineProperty(obj, String(pick(rng, SHADES)), { enumerable: true, get: getter });
          return result(obj);
        }
        if (target < 0.7) {
          const obj = cloneValidScale(c);
          const shade = pick(rng, SHADES);
          Object.defineProperty(obj[String(shade)], 'hex', { enumerable: true, get: getter });
          return result(obj);
        }
        if (target < 0.9) {
          const obj = cloneValidScale(c);
          const shade = pick(rng, SHADES);
          Object.defineProperty((obj[String(shade)] as Record<string, unknown>)['oklch'], 'l', { enumerable: true, get: getter });
          return result(obj);
        }
        const obj: Record<string, unknown> = {};
        Object.defineProperty(obj, '50', { enumerable: true, get: getter });
        return result(obj);
      }
      if (arg === 'parsed') {
        const obj = { ...c.parsed };
        Object.defineProperty(obj, rng() < 0.5 ? 'normalized' : 'rgb', { enumerable: true, get: getter });
        return result(obj, false);
      }
      if (arg === 'analysis') {
        const obj = { ...c.analysis };
        Object.defineProperty(obj, rng() < 0.5 ? 'isAchromatic' : 'oklch', { enumerable: true, get: getter });
        return result(obj, false);
      }
      const obj = {};
      Object.defineProperty(obj, 'valueOf', { get: getter });
      return result(obj, false);
    }
  }
}

export function makeValidCasePool(count: number, seed: number): Case[] {
  const rng = mulberry32(seed);
  const pool: Case[] = [];
  for (let i = 0; i < count; i += 1) {
    const r = Math.floor(rng() * 256);
    const g = Math.floor(rng() * 256);
    const b = Math.floor(rng() * 256);
    const hex = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
    const c = buildCase(hex);
    if (c) pool.push(c);
  }
  return pool;
}

function isShapeValid(value: unknown): value is ScaleValidationResult {
  if (typeof value !== 'object' || value === null) return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result['ok'] === 'boolean' &&
    Array.isArray(result['errors']) &&
    Array.isArray(result['warnings']) &&
    result['errors'].every((e) => typeof e === 'object' && e !== null && typeof (e as Record<string, unknown>)['code'] === 'string') &&
    result['warnings'].every((e) => typeof e === 'object' && e !== null && typeof (e as Record<string, unknown>)['code'] === 'string')
  );
}

/**
 * Execute one seeded malformed-input trial. `structuralScale` means the scale
 * argument itself is malformed in a way that must yield STRUCTURE_INVALID.
 */
export function runTrial(
  rng: () => number,
  pool: Case[],
  index: number,
  onProgress?: (done: number) => void,
): RobustnessOutcome {
  const c = pool[Math.floor(rng() * pool.length)] as Case;
  const roll = rng();
  // ~72% malformed scale, ~18% malformed companion arg, ~10% both.
  const scaleMalformed = roll < 0.72 || roll >= 0.90;
  const companionMalformed = roll >= 0.72;
  const scaleKind: MalformedKind | undefined = scaleMalformed
    ? pick(rng, MALFORMED_KINDS)
    : undefined;
  const parsedKind: MalformedKind | undefined =
    companionMalformed && rng() < 0.45 ? pick(rng, MALFORMED_KINDS) : undefined;
  const analysisKind: MalformedKind | undefined =
    companionMalformed && rng() < 0.45 ? pick(rng, MALFORMED_KINDS) : undefined;
  const slotKind: MalformedKind | undefined =
    companionMalformed && rng() < 0.35 ? pick(rng, MALFORMED_KINDS) : undefined;

  const scaleGen = scaleKind ? makeMalformed(rng, scaleKind, 'scale', c) : { value: cloneValidScale(c), structural: false };
  const parsed = parsedKind ? makeMalformed(rng, parsedKind, 'parsed', c).value : c.parsed;
  const analysis = analysisKind ? makeMalformed(rng, analysisKind, 'analysis', c).value : c.analysis;
  const slot = slotKind ? makeMalformed(rng, slotKind, 'slot', c).value : c.slot;
  const scale = scaleGen.value;
  const structurallyMalformedScale = scaleGen.structural;

  const before = [snapshot(scale), snapshot(parsed), snapshot(analysis), snapshot(slot)];
  const outcome: RobustnessOutcome = {
    primary: c.hex,
    slot: c.slot,
    structuralScale: structurallyMalformedScale,
    scaleKind,
    parsedKind,
    analysisKind,
    slotKind,
  };

  let result: unknown;
  try {
    // Intentionally pass untyped malformed arguments to probe runtime robustness.
    result = validateScale(scale, parsed as never, analysis as never, slot as never);
  } catch (error) {
    outcome.exception = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }

  if (result !== undefined) {
    if (!isShapeValid(result)) {
      outcome.shapeError = `shape=${snapshot(result)}`;
    } else {
      const serialized = JSON.stringify(result);
      try {
        const again = validateScale(scale, parsed as never, analysis as never, slot as never);
        if (JSON.stringify(again) !== serialized) outcome.nondeterministic = true;
      } catch {
        outcome.nondeterministic = true;
      }
      const after = [snapshot(scale), snapshot(parsed), snapshot(analysis), snapshot(slot)];
      if (before.join('|') !== after.join('|')) outcome.mutationDetected = true;
      // A structurally malformed scale must always fail with STRUCTURE_INVALID.
      if (structurallyMalformedScale && scaleKind !== 'throwing-getter') {
        if (result.ok || !result.errors.some((e) => e.code === 'STRUCTURE_INVALID')) {
          outcome.structureMissed = true;
        }
      }
    }
  }

  if (onProgress) onProgress(index + 1);
  return outcome;
}

export function accumulate(stats: RobustnessStats, outcome: RobustnessOutcome): void {
  stats.iterations += 1;
  const bump = (map: Map<string, number>, kind: string | undefined): void => {
    if (kind) map.set(kind, (map.get(kind) ?? 0) + 1);
  };
  bump(stats.scaleKinds, outcome.scaleKind);
  bump(stats.parsedKinds, outcome.parsedKind);
  bump(stats.analysisKinds, outcome.analysisKind);
  bump(stats.slotKinds, outcome.slotKind);
  if (outcome.structuralScale) stats.structuralScaleCases += 1;
  if (outcome.exception !== undefined) {
    stats.exceptions += 1;
    stats.examples.push(outcome);
  } else if (outcome.shapeError !== undefined) {
    stats.shapeErrors += 1;
    stats.examples.push(outcome);
  } else if (outcome.mutationDetected) {
    stats.mutations += 1;
    stats.examples.push(outcome);
  } else if (outcome.nondeterministic) {
    stats.nondeterministic += 1;
    stats.examples.push(outcome);
  } else if (outcome.structureMissed) {
    stats.structureMisses += 1;
    stats.examples.push(outcome);
  }
}
