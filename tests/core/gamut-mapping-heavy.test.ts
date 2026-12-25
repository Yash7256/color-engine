/**
 * Heavy tier (`pnpm test:heavy`, nightly): the 1M seeded gamut-fitting
 * property sweep, moved out of the default test file so `pnpm test`
 * finishes in under 30 seconds. Same assertions, same seed.
 */
import { describe, expect, it } from 'vitest';
import type { OKLCH } from '../../src/core/color-types';
import {
  GAMUT_FIT_TOLERANCE,
  MAX_CHROMA_CAP,
  fitChromaToGamut,
  isInGamut,
} from '../../src/core/gamut-mapping';

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('gamut-mapping heavy property sweep', () => {
  it('satisfies all fit properties over 1M seeded random inputs', () => {
    const seed = 0x5eedc0de;
    console.log(`Seed: ${seed} (0x${seed.toString(16)})`);
    const next = mulberry32(seed);
    const iterations = Number(process.env['STAGE4_GAMUT_PROPERTY_ITERATIONS'] ?? 1_000_000);
    const progressEvery = Math.max(1, Math.floor(iterations / 4));
    let unchanged = 0;

    for (let index = 0; index < iterations; index += 1) {
      const input: OKLCH = { l: next(), c: next() * 0.5, h: -720 + next() * 1800 };
      const wasInGamut = isInGamut(input);
      const fitted = fitChromaToGamut(input);

      expect(Object.is(fitted.l, input.l)).toBe(true);
      expect(Object.is(fitted.h, input.h)).toBe(true);
      expect(fitted.c).toBeLessThanOrEqual(input.c);
      expect(fitted.c).toBeGreaterThanOrEqual(0);
      expect(isInGamut(fitted)).toBe(true);
      expect(fitChromaToGamut(fitted)).toEqual(fitted);

      if (wasInGamut) {
        expect(fitted.c).toBe(input.c);
        unchanged += 1;
      }
      if (!wasInGamut && fitted.c > 0 && fitted.c < MAX_CHROMA_CAP) {
        expect(isInGamut({ l: fitted.l, c: fitted.c + 2 * GAMUT_FIT_TOLERANCE, h: fitted.h })).toBe(
          false,
        );
      }
      if ((index + 1) % progressEvery === 0) {
        process.stdout.write(
          `  progress ${(index + 1).toLocaleString('en-US')}/${iterations.toLocaleString('en-US')}\n`,
        );
      }
    }
    expect(unchanged).toBeGreaterThan(0);
  }, 120_000);
});
