import { describe, expect, it } from 'vitest';

import {
  ANCHOR_LIGHTNESS,
  DARKEST_SHADE,
  LIGHTEST_SHADE,
  POSITION_EPSILON,
  POSITION_THRESHOLDS,
  SHADES,
} from '../../src/adaptive-harmony/constants';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';
import { hexToOklch } from '../../src/core/color-conversion';

const BOUNDARY_TABLE = [
  { threshold: 0.955, shade: 50, shadeBelow: 100 },
  { threshold: 0.915, shade: 100, shadeBelow: 200 },
  { threshold: 0.86, shade: 200, shadeBelow: 300 },
  { threshold: 0.79, shade: 300, shadeBelow: 400 },
  { threshold: 0.71, shade: 400, shadeBelow: 500 },
  { threshold: 0.625, shade: 500, shadeBelow: 600 },
  { threshold: 0.53, shade: 600, shadeBelow: 700 },
  { threshold: 0.425, shade: 700, shadeBelow: 800 },
  { threshold: 0.315, shade: 800, shadeBelow: 900 },
  { threshold: 0.22, shade: 900, shadeBelow: 950 },
] as const;

describe('shade-position', () => {
  it('matches the full boundary table with epsilon tolerance', () => {
    expect(POSITION_EPSILON).toBe(1e-9);
    expect(getShadePosition(1)).toBe(50);
    expect(getShadePosition(0.999)).toBe(50);

    for (const entry of BOUNDARY_TABLE) {
      expect(getShadePosition(entry.threshold + 1e-6)).toBe(entry.shade);
      expect(getShadePosition(entry.threshold)).toBe(entry.shade);
      expect(getShadePosition(entry.threshold - POSITION_EPSILON)).toBe(entry.shade);
      expect(getShadePosition(entry.threshold - 1e-10)).toBe(entry.shade);
      expect(getShadePosition(entry.threshold - 1e-6)).toBe(entry.shadeBelow);
    }

    expect(getShadePosition(0)).toBe(950);
  });

  it('maps every anchor to its own shade', () => {
    for (const shade of SHADES) {
      expect(getShadePosition(ANCHOR_LIGHTNESS[shade])).toBe(shade);
    }
  });

  it('is monotonic in a 0.001-step sweep', () => {
    let previousIndex = 0;
    for (let milli = 1000; milli >= 0; milli -= 1) {
      const shade = getShadePosition(milli / 1000);
      const index = SHADES.indexOf(shade);
      expect(index).toBeGreaterThanOrEqual(previousIndex);
      previousIndex = index;
    }
  });

  it('uses exact table boundaries instead of thousandths rounding', () => {
    expect(getShadePosition(0.5295)).toBe(700);
    expect(getShadePosition(0.5299999)).toBe(700);
  });

  it('clamps out-of-range finite lightness to the ends', () => {
    expect(getShadePosition(1.5)).toBe(LIGHTEST_SHADE);
    expect(getShadePosition(-0.2)).toBe(DARKEST_SHADE);
  });

  it('throws RangeError for non-finite lightness', () => {
    const message = 'Lightness must be a finite number.';
    expect(() => getShadePosition(Number.NaN)).toThrow(new RangeError(message));
    expect(() => getShadePosition(Number.POSITIVE_INFINITY)).toThrow(new RangeError(message));
    expect(() => getShadePosition(Number.NEGATIVE_INFINITY)).toThrow(new RangeError(message));
  });

  it('freezes exported tables and rejects runtime mutation', () => {
    expect(Object.isFrozen(ANCHOR_LIGHTNESS)).toBe(true);
    expect(Object.isFrozen(SHADES)).toBe(true);
    expect(Object.isFrozen(POSITION_THRESHOLDS)).toBe(true);

    const firstThreshold = POSITION_THRESHOLDS[0];
    if (firstThreshold === undefined) {
      throw new Error('Missing first threshold');
    }
    expect(Object.isFrozen(firstThreshold)).toBe(true);

    const snapshot = JSON.stringify([ANCHOR_LIGHTNESS, SHADES, POSITION_THRESHOLDS]);

    expect(() => {
      (ANCHOR_LIGHTNESS as unknown as Record<number, number>)[50] = -1;
    }).toThrow(TypeError);
    expect(() => {
      (SHADES as unknown as number[]).push(999);
    }).toThrow(TypeError);
    expect(() => {
      (POSITION_THRESHOLDS as unknown as unknown[]).push({ shade: 50, min: 0 });
    }).toThrow(TypeError);
    expect(() => {
      (firstThreshold as unknown as { min: number }).min = -1;
    }).toThrow(TypeError);

    expect(JSON.stringify([ANCHOR_LIGHTNESS, SHADES, POSITION_THRESHOLDS])).toBe(snapshot);
  });

  it('positions real colors by their OKLCH lightness', () => {
    const cases: Array<[string, number]> = [
      ['#6750A4', 700],
      ['#FFFFFF', 50],
      ['#000000', 950],
      ['#808080', 600],
    ];

    for (const [hex, expectedShade] of cases) {
      const result = hexToOklch(hex);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error(`Expected ${hex} to convert`);
      }
      expect(getShadePosition(result.value.l)).toBe(expectedShade);
    }
  });

  it('keeps anchor and threshold tables internally consistent', () => {
    expect(SHADES).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
    expect(POSITION_THRESHOLDS.map((entry) => entry.shade)).toEqual([
      50, 100, 200, 300, 400, 500, 600, 700, 800, 900,
    ]);

    const anchorValues = SHADES.map((shade) => ANCHOR_LIGHTNESS[shade]);
    for (let index = 1; index < anchorValues.length; index += 1) {
      const current = anchorValues[index];
      const previous = anchorValues[index - 1];
      expect(current).toBeDefined();
      expect(previous).toBeDefined();
      if (current === undefined || previous === undefined) {
        throw new Error('Missing anchor value');
      }
      expect(current).toBeLessThan(previous);
    }

    for (let index = 1; index < POSITION_THRESHOLDS.length; index += 1) {
      const current = POSITION_THRESHOLDS[index];
      const previous = POSITION_THRESHOLDS[index - 1];
      expect(current).toBeDefined();
      expect(previous).toBeDefined();
      if (current === undefined || previous === undefined) {
        throw new Error('Missing threshold value');
      }
      expect(current.min).toBeLessThan(previous.min);
    }

    // Every threshold is between its own anchor and the next anchor down.
    for (let index = 0; index < POSITION_THRESHOLDS.length; index += 1) {
      const entry = POSITION_THRESHOLDS[index];
      const nextShade = SHADES[index + 1];
      expect(entry).toBeDefined();
      expect(nextShade).toBeDefined();
      if (entry === undefined || nextShade === undefined) {
        throw new Error('Missing threshold/shade value');
      }
      expect(entry.min).toBeLessThanOrEqual(ANCHOR_LIGHTNESS[entry.shade]);
      expect(entry.min).toBeGreaterThan(ANCHOR_LIGHTNESS[nextShade]);
    }
  });
});
