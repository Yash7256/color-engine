/**
 * Shared seeded malformed-options generator and trial checker for Stage 6.
 * Used by both the Vitest subset and the 1,000,000-trial audit script.
 */

import {
  ColorEngineError,
  generateAdaptiveHarmony,
  SHADES,
  tryGenerateAdaptiveHarmony,
} from '../../src/index';
import type { AdaptiveHarmonyResult } from '../../src/index';
import { hexByte, mulberry32 } from './audit-stage5-lib';

export interface MalformedStats {
  trials: number;
  valid: number;
  colorEngineErrors: number;
  otherErrors: number;
  tryExceptions: number;
  shapeErrors: number;
  longEchoLeaks: number;
  codeCounts: Record<string, number>;
}

export function createMalformedStats(): MalformedStats {
  return {
    trials: 0,
    valid: 0,
    colorEngineErrors: 0,
    otherErrors: 0,
    tryExceptions: 0,
    shapeErrors: 0,
    longEchoLeaks: 0,
    codeCounts: {},
  };
}

export interface MalformedTrial {
  code: string | null;
  ok: boolean;
  otherError: boolean;
  shapeError: boolean;
  longEchoLeak: boolean;
}

export function accumulateMalformed(stats: MalformedStats, trial: MalformedTrial): void {
  stats.trials += 1;
  if (trial.ok) stats.valid += 1;
  else stats.colorEngineErrors += 1;
  if (trial.code !== null) {
    stats.codeCounts[trial.code] = (stats.codeCounts[trial.code] ?? 0) + 1;
  }
  if (trial.otherError) stats.otherErrors += 1;
  if (trial.shapeError) stats.shapeErrors += 1;
  if (trial.longEchoLeak) stats.longEchoLeaks += 1;
}

function randomHex(rng: () => number): string {
  return `#${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}${hexByte(Math.floor(rng() * 256))}`;
}

function randomGarbage(rng: () => number, length: number): string {
  const alphabet = '0123456789abcdefgGhHzZ \n\r\t#';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet.charAt(Math.floor(rng() * alphabet.length));
  }
  return out;
}

export function makeMalformedOptions(rng: () => number): unknown {
  const kind = Math.floor(rng() * 19);
  const hex = randomHex(rng);
  switch (kind) {
    case 0:
      return null;
    case 1:
      return undefined;
    case 2:
      return Math.floor(rng() * 1e9) - 5e8;
    case 3:
      return rng() < 0.5;
    case 4:
      return rng() < 0.6 ? hex : randomGarbage(rng, Math.floor(rng() * 80));
    case 5:
      return Symbol('primary');
    case 6:
      return BigInt(Math.floor(rng() * 1000));
    case 7:
      return () => hex;
    case 8:
      return rng() < 0.5 ? [] : [hex, 1];
    case 9:
      return rng() < 0.5 ? new Date(0) : new Map([['primary', hex]]);
    case 10:
      return {};
    case 11:
      return { other: hex };
    case 12:
      return { primary: hex, extra: Math.floor(rng() * 100) };
    case 13: {
      const badPrimary = [null, undefined, 123, true, {}, [], Symbol('p')][Math.floor(rng() * 7)];
      return { primary: badPrimary };
    }
    case 14:
      return { primary: undefined };
    case 15: {
      const badHex = [
        hex.slice(1),
        `#${hex.slice(1, 5)}`,
        `#${hex.slice(1)}00`,
        `#${randomGarbage(rng, 6)}`,
        ` ${hex}`,
        `#${randomGarbage(rng, 64)}`,
      ][Math.floor(rng() * 6)];
      return { primary: badHex };
    }
    case 16:
      return rng() < 0.5
        ? Object.freeze({ primary: hex })
        : Object.assign(Object.create(null) as object, { primary: hex });
    case 17:
      return {
        get primary(): unknown {
          throw new Error('getter boom');
        },
      };
    default:
      return new Proxy(
        { primary: hex },
        {
          ownKeys(): string[] {
            throw new Error('ownKeys boom');
          },
        },
      );
  }
}

function isResultShape(value: unknown): value is AdaptiveHarmonyResult {
  if (typeof value !== 'object' || value === null || !Object.isFrozen(value)) return false;
  const result = value as Partial<AdaptiveHarmonyResult>;
  if (result.mode !== 'adaptive-harmony' || !Object.isFrozen(result.shades)) return false;
  const shades = result.shades as Record<string, unknown> | undefined;
  if (shades === undefined || Object.keys(shades).length !== SHADES.length) return false;
  if (!SHADES.every((shade) => typeof shades[shade] === 'string')) return false;
  const metadata = result.metadata;
  if (metadata === undefined || !Object.isFrozen(metadata) || !Array.isArray(metadata.warnings)) return false;
  return Object.isFrozen(metadata.warnings);
}

export function runMalformedTrial(rng: () => number): MalformedTrial {
  const options = makeMalformedOptions(rng);
  let code: string | null = null;
  let ok = false;
  let otherError = false;
  let shapeError = false;
  let longEchoLeak = false;

  try {
    const value = generateAdaptiveHarmony(options);
    ok = true;
    if (!isResultShape(value)) shapeError = true;
  } catch (error) {
    if (error instanceof ColorEngineError) {
      code = error.code;
      if (typeof options === 'string' && options.length > 32 && error.message.includes(options)) {
        longEchoLeak = true;
      }
    } else {
      otherError = true;
      shapeError = true;
    }
  }

  try {
    const tried = tryGenerateAdaptiveHarmony(options);
    if (ok) {
      if (!tried.ok || !isResultShape(tried.value)) shapeError = true;
    } else if (tried.ok || !(tried.error instanceof ColorEngineError) || tried.error.code !== code) {
      shapeError = true;
    }
  } catch {
    shapeError = true;
  }

  return { code, ok, otherError, shapeError, longEchoLeak };
}

export const MALFORMED_SEED = 0x6a1f0b6d;

export function runMalformedSweep(trials: number, seed = MALFORMED_SEED): MalformedStats {
  const rng = mulberry32(seed);
  const stats = createMalformedStats();
  for (let i = 0; i < trials; i += 1) {
    accumulateMalformed(stats, runMalformedTrial(rng));
  }
  return stats;
}
