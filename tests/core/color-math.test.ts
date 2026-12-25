import { describe, expect, it } from 'vitest';

import {
  ACHROMATIC_EPSILON,
  clamp,
  degreesToRadians,
  isAchromatic,
  normalizeHue,
  oklabDistance,
  radiansToDegrees,
} from '../../src/core/color-math';

describe('color-math', () => {
  it('clamps values into a range', () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(clamp(0, 0, 1)).toBe(0);
    expect(clamp(1, 0, 1)).toBe(1);
  });

  it('converts degrees and radians', () => {
    expect(degreesToRadians(180)).toBe(Math.PI);
    expect(radiansToDegrees(Math.PI)).toBe(180);
    expect(degreesToRadians(0)).toBe(0);
    expect(radiansToDegrees(0)).toBe(0);
  });

  it('normalizes hue to [0, 360)', () => {
    expect(normalizeHue(0)).toBe(0);
    expect(normalizeHue(360)).toBe(0);
    expect(normalizeHue(-360)).toBe(0);
    expect(normalizeHue(720)).toBe(0);
    expect(normalizeHue(-0)).toBe(0);
    expect(normalizeHue(-30)).toBe(330);
    expect(normalizeHue(390)).toBe(30);
    expect(normalizeHue(-390)).toBe(330);
    expect(normalizeHue(60)).toBe(60);
    expect(normalizeHue(200)).toBe(200);
  });

  it('maps non-finite hues to 0', () => {
    expect(normalizeHue(Number.NaN)).toBe(0);
    expect(normalizeHue(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeHue(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('exports the achromatic epsilon and separates grays from tints', () => {
    expect(ACHROMATIC_EPSILON).toBe(1e-6);
    expect(isAchromatic(0)).toBe(true);
    expect(isAchromatic(3.7e-8)).toBe(true);
    expect(isAchromatic(ACHROMATIC_EPSILON - Number.EPSILON)).toBe(true);
    expect(isAchromatic(ACHROMATIC_EPSILON)).toBe(false);
    expect(isAchromatic(1.06e-3)).toBe(false);
  });

  it('computes OKLab Euclidean distance for Lab and LCH inputs', () => {
    expect(oklabDistance({ l: 0.5, a: 0, b: 0 }, { l: 0.5, a: 0, b: 0 })).toBe(0);
    expect(oklabDistance({ l: 0, a: 0, b: 0 }, { l: 1, a: 0, b: 0 })).toBeCloseTo(1, 12);

    // Same point expressed as OKLCH.
    const asLch = { l: 0.7, c: 0.1, h: 30 };
    expect(oklabDistance(asLch, asLch)).toBeCloseTo(0, 12);

    // Hue normalization applies for LCH input.
    expect(oklabDistance({ l: 0.5, c: 0.1, h: 390 }, { l: 0.5, c: 0.1, h: 30 })).toBeCloseTo(0, 12);

    // LCH -> Lab must multiply by cos/sin; division changes both axes measurably.
    for (const hue of [60, 200]) {
      const radians = degreesToRadians(hue);
      const lab = {
        l: 0.6,
        a: 0.1 * Math.cos(radians),
        b: 0.1 * Math.sin(radians),
      };
      expect(oklabDistance({ l: 0.6, c: 0.1, h: hue }, lab)).toBeCloseTo(0, 12);
    }
  });
});
