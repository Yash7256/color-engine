/**
 * Table test for every public warning code: shape, plain-language message
 * (with the measured number and limit), shade/shades fields, and JSON safety.
 * Expected values are pinned from real primaries through the public API.
 */
import { describe, expect, it } from 'vitest';
import { generateAdaptiveHarmony } from '../../src/index';
import type { AdaptiveHarmonyWarning } from '../../src/index';

interface WarningCase {
  primary: string;
  expected: AdaptiveHarmonyWarning;
}

const cases: WarningCase[] = [
  {
    primary: '#000C18',
    expected: {
      code: 'HUE_DRIFT',
      shade: 900,
      message:
        'Shade 900 drifts 5.2 degrees in hue from your primary after rounding to HEX (limit 5).',
      value: 5.245565,
      limit: 5,
    },
  },
  {
    primary: '#54FFFF',
    expected: {
      code: 'MIN_LIGHTNESS_STEP',
      shade: 100,
      message:
        'Shades 50 and 100 are only 0.019579 apart in lightness (minimum 0.02), so they may look nearly identical.',
      value: 0.019579,
      limit: 0.02,
      shades: [50, 100],
    },
  },
  {
    primary: '#99FFA2',
    expected: {
      code: 'STEP_RATIO',
      shade: null,
      message:
        'The largest lightness step, between shades 50 and 100, is 4.1003 times the smallest step (limit 4), so the scale may look uneven.',
      value: 4.100314,
      limit: 4,
      shades: [50, 100],
    },
  },
];

describe('public warnings table', () => {
  for (const { primary, expected } of cases) {
    it(`produces the documented ${expected.code} warning for ${primary}`, () => {
      const result = generateAdaptiveHarmony({ primary });
      const warning = result.metadata.warnings.find((item) => item.code === expected.code);
      expect(warning).toEqual(expected);
      // JSON-safe: no undefined values, round-trips through JSON unchanged.
      expect(Object.values(warning ?? {})).not.toContain(undefined);
      expect(JSON.parse(JSON.stringify(warning)) as unknown).toEqual(warning);
      expect(Object.isFrozen(warning)).toBe(true);
      if (warning?.shades !== undefined) {
        expect(Object.isFrozen(warning.shades)).toBe(true);
      }
    });
  }

  it('covers every warning code exactly once in the table', () => {
    expect(cases.map((item) => item.expected.code).sort()).toEqual([
      'HUE_DRIFT',
      'MIN_LIGHTNESS_STEP',
      'STEP_RATIO',
    ]);
  });
});
