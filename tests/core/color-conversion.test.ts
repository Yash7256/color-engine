import { converter, parse } from 'culori';
import { describe, expect, it } from 'vitest';

import {
  clampToSrgbChannel,
  hexToOklch,
  isLinearRgbInGamut,
  linearRgbToOklab,
  linearRgbToRgb255,
  linearToSrgb,
  oklabToLinearRgb,
  oklabToOklch,
  oklchToHex,
  oklchToOklab,
  srgbToLinear,
} from '../../src/core/color-conversion';
import { ACHROMATIC_EPSILON, GAMUT_EPSILON, normalizeHue } from '../../src/core/color-math';
import type { OKLCH } from '../../src/core/color-types';

const toCuloriOklch = converter('oklch');
const toCuloriRgb = converter('rgb');

function expectClose(actual: number, expected: number, tolerance: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function expectOklchClose(
  actual: { l: number; c: number; h: number },
  expected: { l?: number; c?: number; h?: number },
  tolerance: number,
): void {
  expectClose(actual.l, expected.l ?? 0, tolerance);
  expectClose(actual.c, expected.c ?? 0, tolerance);
  const expectedHue = expected.h ?? 0;
  const expectedC = expected.c ?? 0;
  if (expectedC < ACHROMATIC_EPSILON || actual.c < ACHROMATIC_EPSILON) {
    // Hue is meaningless/normalized for neutrals; don't compare it strictly.
    return;
  }
  const hueDelta = Math.min(
    Math.abs(actual.h - expectedHue),
    360 - Math.abs(actual.h - expectedHue),
  );
  expect(hueDelta).toBeLessThanOrEqual(tolerance * 360);
}

function randomRgb(seed: number): { r: number; g: number; b: number } {
  let value = seed >>> 0;
  const next = (): number => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value % 256;
  };
  return { r: next(), g: next(), b: next() };
}

function hexFromRgb(rgb: { r: number; g: number; b: number }): string {
  const toHex = (channel: number): string => channel.toString(16).toUpperCase().padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

describe('color-conversion', () => {
  it('converts anchor colors within 1e-3', () => {
    const anchors = [
      { hex: '#FFFFFF', l: 1, c: 0, h: 0 },
      { hex: '#000000', l: 0, c: 0, h: 0 },
      { hex: '#FF0000', l: 0.627955, c: 0.257683, h: 29.233885 },
      { hex: '#00FF00', l: 0.86644, c: 0.294827, h: 142.495339 },
      { hex: '#0000FF', l: 0.452014, c: 0.313214, h: 264.052021 },
    ] as const;

    for (const anchor of anchors) {
      const result = hexToOklch(anchor.hex);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error('Expected anchor conversion to succeed');
      }
      expectClose(result.value.l, anchor.l, 1e-3);
      expectClose(result.value.c, anchor.c, 1e-3);
      if (anchor.c > 0) {
        expectClose(result.value.h, anchor.h, 1e-3);
      } else {
        expect(result.value.h).toBe(0);
      }
    }
  });

  it('matches culori for 50+ representative colors within 1e-4', () => {
    const samples = [
      '#6750A4',
      '#1A73E8',
      '#B00020',
      '#018786',
      '#FFB300',
      '#795548',
      '#607D8B',
      '#E91E63',
      '#9C27B0',
      '#3F51B5',
      '#2196F3',
      '#03A9F4',
      '#00BCD4',
      '#009688',
      '#4CAF50',
      '#8BC34A',
      '#CDDC39',
      '#FFEB3B',
      '#FFC107',
      '#FF9800',
      '#FF5722',
      '#9E9E9E',
      '#FAFAFA',
      '#212121',
      '#7F7F7F',
      '#808080',
      '#010203',
      '#FEEFED',
      '#123456',
      '#654321',
      '#ABCDEF',
      '#0F0F0F',
      '#F0F0F0',
      '#336699',
      '#996633',
      '#55AA55',
      '#AA55AA',
      '#55AAAA',
      '#AA5555',
      '#C0FFEE',
      '#BADA55',
      '#DEADBE',
      '#0B7285',
      '#364FC7',
      '#5C940D',
      '#D9480F',
      '#A61E4D',
      '#862E9C',
      '#1864AB',
      '#087F5B',
      '#E67700',
      '#5F3DC4',
    ];

    expect(samples.length).toBeGreaterThanOrEqual(50);

    for (const hex of samples) {
      const actual = hexToOklch(hex);
      const expected = toCuloriOklch(hex);
      expect(actual.ok).toBe(true);
      expect(expected).toBeDefined();
      if (!actual.ok || !expected) {
        throw new Error(`Missing conversion result for ${hex}`);
      }
      expectOklchClose(actual.value, expected, 1e-4);
    }
  });

  it('round-trips HEX -> OKLCH -> HEX identically over a ~50k deterministic sample', () => {
    let mismatches = 0;
    const total = 50_000;

    for (let index = 0; index < total; index += 1) {
      const rgb = randomRgb(index + 1);
      const hex = hexFromRgb(rgb);
      const okLch = hexToOklch(hex);
      expect(okLch.ok).toBe(true);
      if (!okLch.ok) {
        throw new Error(`Failed to parse ${hex}`);
      }
      const roundTripped = oklchToHex(okLch.value);
      if (roundTripped !== hex) {
        mismatches += 1;
      }
    }

    expect(mismatches).toBe(0);
  });

  it('treats all 256 grayscale values as neutral with hue 0', () => {
    for (let channel = 0; channel <= 255; channel += 1) {
      const hex = `#${channel.toString(16).toUpperCase().padStart(2, '0').repeat(3)}`;
      const result = hexToOklch(hex);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error(`Failed to parse ${hex}`);
      }
      expect(result.value.c).toBeLessThan(ACHROMATIC_EPSILON);
      expect(result.value.h).toBe(0);
      expect(Number.isNaN(result.value.h)).toBe(false);
    }
  });

  it('keeps hue normalized and never NaN across generated colors', () => {
    for (let index = 0; index < 5000; index += 1) {
      const hex = hexFromRgb(randomRgb(index * 97 + 13));
      const result = hexToOklch(hex);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error(`Failed to parse ${hex}`);
      }
      expect(Number.isNaN(result.value.h)).toBe(false);
      expect(result.value.h).toBeGreaterThanOrEqual(0);
      expect(result.value.h).toBeLessThan(360);
      expect(result.value.h).toBe(normalizeHue(result.value.h));
    }
  });

  it('reports invalid hex through hexToOklch without throwing', () => {
    expect(hexToOklch('nope')).toEqual({
      ok: false,
      error: {
        code: 'MISSING_HASH',
        message: "Hex color must start with '#'.",
      },
    });
  });

  it('handles linear/srgb edge behavior and float-noise negatives', () => {
    expect(srgbToLinear({ r: 0, g: 0, b: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(srgbToLinear({ r: 255, g: 255, b: 255 }).r).toBeCloseTo(1, 12);

    const noisy = linearToSrgb({ r: -1e-15, g: -1e-15, b: -1e-15 });
    expect(noisy.r).toBe(0);
    expect(noisy.g).toBe(0);
    expect(noisy.b).toBe(0);

    const belowEpsilon = linearToSrgb({ r: -1e-9, g: 0, b: 0 });
    expect(belowEpsilon.r).toBeLessThan(0);

    // Also exercise float-noise clamping on the hex-byte path.
    expect(linearRgbToRgb255({ r: -1e-15, g: 0, b: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(linearRgbToRgb255({ r: -1e-9, g: 0, b: 0 }).r).toBeCloseTo(0, 12);
  });

  it('covers Lab/LCH and gamut helpers', () => {
    const lab = linearRgbToOklab(srgbToLinear({ r: 103, g: 80, b: 164 }));
    const lch = oklabToOklch(lab);
    const backLab = oklchToOklab(lch);
    expect(backLab.l).toBeCloseTo(lab.l, 12);
    expect(backLab.a).toBeCloseTo(lab.a, 12);
    expect(backLab.b).toBeCloseTo(lab.b, 12);

    expect(oklchToOklab({ l: 0.5, c: ACHROMATIC_EPSILON / 2, h: 200 })).toEqual({
      l: 0.5,
      a: 0,
      b: 0,
    });
    const tinted = oklchToOklab({ l: 0.5, c: 0.001, h: 200 });
    expect(tinted.a).toBeCloseTo(0.001 * Math.cos((200 * Math.PI) / 180), 12);
    expect(tinted.b).toBeCloseTo(0.001 * Math.sin((200 * Math.PI) / 180), 12);
    expect(oklabToOklch({ l: 0.5, a: 0, b: 0 })).toEqual({ l: 0.5, c: 0, h: 0 });

    const linear = oklabToLinearRgb({ l: 0.5, a: 0, b: 0 });
    expect(isLinearRgbInGamut(linear)).toBe(true);
    expect(isLinearRgbInGamut({ r: -1e-13, g: 0, b: 1 })).toBe(true);
    expect(isLinearRgbInGamut({ r: -0.001, g: 0, b: 0 })).toBe(false);
    expect(isLinearRgbInGamut({ r: 1.001, g: 0, b: 0 })).toBe(false);

    expect(linearRgbToRgb255({ r: 0, g: 0.5, b: 1 })).toEqual({ r: 0, g: 188, b: 255 });
  });

  it('logs the OKLCH of #6750A4', () => {
    const result = hexToOklch('#6750A4');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('Expected #6750A4 to parse');
    }
    console.log('OKLCH #6750A4:', result.value);
    // Sanity check against the known reference neighborhood.
    expect(result.value.l).toBeCloseTo(0.496, 3);
    expect(result.value.c).toBeCloseTo(0.13, 2);
    expect(result.value.h).toBeCloseTo(293.7, 1);
  });

  it('round-trips a known out-of-gamut edge through linear space predictably', () => {
    // Not a gamut-mapping test; just ensures conversions remain deterministic.
    const culoriRgb = toCuloriRgb(parse('oklch(0.2 0.2 250)'));
    expect(culoriRgb).toBeDefined();
    if (!culoriRgb) {
      throw new Error('culori conversion failed');
    }
    // culori gives an out-of-gamut rgb; our path should still produce finite numbers.
    const linear = srgbToLinear({
      r: Math.round((culoriRgb.r ?? 0) * 255),
      g: Math.round((culoriRgb.g ?? 0) * 255),
      b: Math.round((culoriRgb.b ?? 0) * 255),
    });
    expect(Number.isFinite(linear.r)).toBe(true);
  });

  it.each(['#010102', '#FEFFFF', '#7D8C82', '#F0F7F2', '#0E1310'] as const)(
    'round-trips regression color %s exactly',
    (hex) => {
      const result = hexToOklch(hex);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error(`Expected ${hex} to parse`);
      }
      expect(oklchToHex(result.value)).toBe(hex);
    },
  );

  it('throws RangeError for out-of-domain oklchToHex inputs', () => {
    const cases: Array<{ name: string; color: OKLCH; message: RegExp }> = [
      { name: 'NaN l', color: { l: Number.NaN, c: 0.1, h: 0 }, message: /l must be finite/ },
      { name: 'NaN c', color: { l: 0.5, c: Number.NaN, h: 0 }, message: /c must be finite/ },
      { name: 'NaN h', color: { l: 0.5, c: 0.1, h: Number.NaN }, message: /h must be finite/ },
      {
        name: 'Infinity l',
        color: { l: Number.POSITIVE_INFINITY, c: 0.1, h: 0 },
        message: /l must be finite/,
      },
      {
        name: 'Infinity c',
        color: { l: 0.5, c: Number.POSITIVE_INFINITY, h: 0 },
        message: /c must be finite/,
      },
      {
        name: 'Infinity h',
        color: { l: 0.5, c: 0.1, h: Number.POSITIVE_INFINITY },
        message: /h must be finite/,
      },
      { name: 'negative chroma', color: { l: 0.5, c: -0.1, h: 20 }, message: /c must be >= 0/ },
      { name: 'l below 0', color: { l: -0.5, c: 0.1, h: 20 }, message: /l must be within/ },
      { name: 'l above 1', color: { l: 1.5, c: 0.1, h: 20 }, message: /l must be within/ },
      {
        name: 'out-of-gamut r',
        color: { l: 0.5, c: 0.4, h: 180 },
        message: /outside sRGB gamut \(linear r channel/,
      },
      {
        name: 'out-of-gamut g',
        color: { l: 0.5, c: 0.4, h: 0 },
        message: /outside sRGB gamut \(linear g channel/,
      },
      {
        name: 'out-of-gamut b',
        color: { l: 0.5, c: 0.4, h: 90 },
        message: /outside sRGB gamut \(linear b channel/,
      },
    ];

    for (const entry of cases) {
      expect(() => oklchToHex(entry.color), entry.name).toThrow(RangeError);
      expect(() => oklchToHex(entry.color), entry.name).toThrow(entry.message);
    }
  });

  it('normalizes finite hue and clamps only gamut epsilon noise', () => {
    const hexPattern = /^#[0-9A-F]{6}$/;
    expect(oklchToHex({ l: 0.5, c: 0, h: 360 })).toBe(oklchToHex({ l: 0.5, c: 0, h: 0 }));
    expect(oklchToHex({ l: 0.5, c: 0, h: -30 })).toBe(oklchToHex({ l: 0.5, c: 0, h: 330 }));
    expect(oklchToHex({ l: 0.5, c: 0.1, h: 720 })).toBe(oklchToHex({ l: 0.5, c: 0.1, h: 0 }));
    expect(oklchToHex({ l: -GAMUT_EPSILON / 2, c: 0, h: 0 })).toBe('#000000');
    expect(oklchToHex({ l: -GAMUT_EPSILON, c: 0, h: 0 })).toBe('#000000');
    expect(oklchToHex({ l: 1 + GAMUT_EPSILON / 2, c: 0, h: 0 })).toBe('#FFFFFF');
    expect(oklchToHex({ l: 1 + GAMUT_EPSILON, c: 0, h: 0 })).toBe('#FFFFFF');

    for (const hex of ['#010102', '#FEFFFF', '#7D8C82', '#FFFFFF', '#000000']) {
      const result = hexToOklch(hex);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(oklchToHex(result.value)).toMatch(hexPattern);
      }
    }
  });

  it('covers exact transfer thresholds, gamut epsilon edges, and byte scaling', () => {
    expect(srgbToLinear({ r: 0.04045 * 255, g: 0, b: 0 }).r).toBeCloseTo(0.04045 / 12.92, 14);
    expect(linearToSrgb({ r: 0.0031308, g: 0, b: 0 }).r).toBeCloseTo(0.040449936, 12);
    expect(linearToSrgb({ r: -1e-12, g: 0, b: 0 }).r).toBe(0);
    expect(isLinearRgbInGamut({ r: -1e-12, g: 0, b: 1 })).toBe(true);
    expect(isLinearRgbInGamut({ r: 0, g: 0, b: 1 + 1e-12 })).toBe(true);
    expect(linearRgbToRgb255({ r: 0.5, g: 0, b: 0 })).toEqual({ r: 188, g: 0, b: 0 });
  });

  it('allows exactly the gamut epsilon and reports the offending channel above it', () => {
    expect(clampToSrgbChannel(-GAMUT_EPSILON, 'r')).toBe(0);
    expect(clampToSrgbChannel(0, 'g')).toBe(0);
    expect(clampToSrgbChannel(1, 'b')).toBe(1);
    expect(clampToSrgbChannel(0.5, 'r')).toBe(0.5);
    expect(clampToSrgbChannel(1 + GAMUT_EPSILON, 'r')).toBe(1);
    expect(() => clampToSrgbChannel(-GAMUT_EPSILON * 2, 'g')).toThrow(/linear g channel/);
    expect(() => clampToSrgbChannel(1 + GAMUT_EPSILON * 2, 'b')).toThrow(/linear b channel/);
  });
});
