import { describe, expect, it } from 'vitest';

import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment';
import { CHROMA_RATIO_CAP, CHROMA_WEIGHTS, SHADES } from '../../src/adaptive-harmony/constants';

describe('adjustChroma', () => {
  it('returns ratio 1 at the primary slot', () => {
    for (const slot of SHADES) {
      expect(adjustChroma(0.12, slot, slot, false)).toBeCloseTo(0.12, 12);
    }
  });

  it('applies the chroma ratio cap (slot 50 primary on shade 500)', () => {
    // weight 500 / weight 50 = 1.0 / 0.15 = 6.666..., capped to 1.5
    expect(CHROMA_WEIGHTS[50]).toBe(0.15);
    expect(CHROMA_WEIGHTS[500]).toBe(1.0);
    expect(adjustChroma(0.1, 50, 500, false)).toBeCloseTo(0.15, 12);
    expect(adjustChroma(0.1, 50, 500, false)).toBeCloseTo(0.1 * CHROMA_RATIO_CAP, 12);
  });

  it('returns 0 for neutral primaries', () => {
    expect(adjustChroma(0.2, 500, 700, true)).toBe(0);
    expect(adjustChroma(0.2, 50, 500, true)).toBe(0);
  });

  it('keeps zero chroma at zero (arithmetic path, no special branch needed)', () => {
    for (const slot of SHADES) {
      for (const shade of SHADES) {
        expect(adjustChroma(0, slot, shade, false)).toBe(0);
      }
    }
    // -0 is also safe
    expect(Object.is(adjustChroma(-0, 500, 700, false), 0)).toBe(true);
  });

  it('never returns a negative value', () => {
    const samples = [0, 0.01, 0.1, 0.3, 1];
    for (const primaryC of samples) {
      for (const slot of SHADES) {
        for (const shade of SHADES) {
          const value = adjustChroma(primaryC, slot, shade, false);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    }

    // Defensive: negative/non-finite primary chroma is clamped to safe behavior.
    expect(adjustChroma(-0.2, 500, 700, false)).toBe(0);
    expect(adjustChroma(Number.NaN, 500, 700, false)).toBe(0);
    expect(adjustChroma(Number.POSITIVE_INFINITY, 500, 700, false)).toBe(0);
  });

  it('scales chroma down for lighter/darker low-weight shades without capping', () => {
    // 500 -> 50: 0.15 / 1.0 = 0.15
    expect(adjustChroma(0.2, 500, 50, false)).toBeCloseTo(0.03, 12);
    // 500 -> 700: CHROMA_WEIGHTS[700] / CHROMA_WEIGHTS[500] = 0.92
    expect(adjustChroma(0.2, 500, 700, false)).toBeCloseTo(0.2 * (0.92 / 1.0), 12);
  });
});
