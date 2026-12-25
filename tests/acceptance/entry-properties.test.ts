/**
 * Stage 6 property sweep: 100,000 seeded random HEX values through the public
 * `generateAdaptiveHarmony` entry.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { SHADES, generateAdaptiveHarmony } from '../../src/index';
import { hexByte, mulberry32 } from '../../scripts/audit/audit-stage5-lib';

const SEED = 0x51a6e6e6;
const TRIALS = 100_000;

interface Stats {
  exceptions: number;
  wrongKeyCount: number;
  slotMismatch: number;
  caseMismatch: number;
  shortMismatch: number;
  frozenFailures: number;
  nondeterministic: number;
  warnings: number;
}

function createStats(): Stats {
  return {
    exceptions: 0,
    wrongKeyCount: 0,
    slotMismatch: 0,
    caseMismatch: 0,
    shortMismatch: 0,
    frozenFailures: 0,
    nondeterministic: 0,
    warnings: 0,
  };
}

/** Case-insensitive fingerprint: primary.input preserves the caller's string by design. */
function fingerprint(result: ReturnType<typeof generateAdaptiveHarmony>): string {
  return JSON.stringify({ ...result, primary: { ...result.primary, input: '*' } });
}

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  if (!Object.isFrozen(value)) return false;
  for (const child of Object.values(value)) {
    if (!isDeepFrozen(child)) return false;
  }
  return true;
}

let stats: Stats;

beforeAll(() => {
  const rng = mulberry32(SEED);
  stats = createStats();
  for (let i = 0; i < TRIALS; i += 1) {
    const r = Math.floor(rng() * 256);
    const g = Math.floor(rng() * 256);
    const b = Math.floor(rng() * 256);
    const hex = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;

    try {
      const result = generateAdaptiveHarmony({ primary: hex });
      const keys = Object.keys(result.shades);
      if (keys.length !== SHADES.length || SHADES.some((s) => !result.shades[s])) {
        stats.wrongKeyCount += 1;
      }
      if (result.shades[result.primary.assignedShade] !== result.primary.normalized) {
        stats.slotMismatch += 1;
      }

      const lower = hex.toLowerCase();
      const mixed = `#${hex.slice(1, 3).toLowerCase()}${hex.slice(3, 5)}${hex.slice(5, 7).toLowerCase()}`;
      const lowerResult = generateAdaptiveHarmony({ primary: lower });
      const mixedResult = generateAdaptiveHarmony({ primary: mixed });
      if (
        lowerResult.primary.normalized !== result.primary.normalized ||
        fingerprint(lowerResult) !== fingerprint(result) ||
        fingerprint(mixedResult) !== fingerprint(result)
      ) {
        stats.caseMismatch += 1;
      }

      if ((r & 0x0f) === r >> 4 && (g & 0x0f) === g >> 4 && (b & 0x0f) === b >> 4) {
        const short = `#${hexByte(r)[0]}${hexByte(g)[0]}${hexByte(b)[0]}`.toLowerCase();
        const shortResult = generateAdaptiveHarmony({ primary: short });
        if (JSON.stringify(shortResult.shades) !== JSON.stringify(result.shades)) {
          stats.shortMismatch += 1;
        }
      }

      if (!isDeepFrozen(result)) {
        stats.frozenFailures += 1;
      }
      if (JSON.stringify(generateAdaptiveHarmony({ primary: hex })) !== JSON.stringify(result)) {
        stats.nondeterministic += 1;
      }
      stats.warnings += result.metadata.warnings.length;
    } catch {
      stats.exceptions += 1;
    }
  }
}, 180_000);

describe(`generateAdaptiveHarmony properties (${TRIALS.toLocaleString('en-US')} seeded HEX values)`, () => {
  it('never throws', () => expect(stats.exceptions).toBe(0));
  it('has exactly 11 distinct shade keys', () => expect(stats.wrongKeyCount).toBe(0));
  it('reproduces the exact input at its assigned slot', () => expect(stats.slotMismatch).toBe(0));
  it('is case-insensitive', () => expect(stats.caseMismatch).toBe(0));
  it('accepts equivalent #RGB shorthand', () => expect(stats.shortMismatch).toBe(0));
  it('returns deeply frozen results', () => expect(stats.frozenFailures).toBe(0));
  it('is deterministic', () => expect(stats.nondeterministic).toBe(0));
});
