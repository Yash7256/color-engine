import { describe, expect, it } from 'vitest';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import { parseHex } from '../../src/core/color-parser';
import { ACHROMATIC_EPSILON } from '../../src/core/color-math';

function mustParse(hex: string) {
  const result = parseHex(hex);
  if (!result.ok) {
    throw new Error(`Expected ${hex} to parse`);
  }
  return result.value;
}

describe('analyzePrimary', () => {
  it('returns OKLCH, achromatic flag, gamut flag, and a fresh rgb for a chromatic color', () => {
    const parsed = mustParse('#6750A4');
    const analysis = analyzePrimary(parsed);

    expect(analysis.rgb).toEqual({ r: 103, g: 80, b: 164 });
    expect(analysis.rgb).not.toBe(parsed.rgb);
    expect(analysis.isAchromatic).toBe(false);
    expect(analysis.inGamut).toBe(true);
    expect(analysis.oklch.c).toBeGreaterThanOrEqual(ACHROMATIC_EPSILON);
    expect(analysis.oklch.l).toBeGreaterThan(0);
    expect(analysis.oklch.l).toBeLessThan(1);
    expect(analysis.oklch.h).toBeGreaterThanOrEqual(0);
    expect(analysis.oklch.h).toBeLessThan(360);
  });

  it('marks exact grays as achromatic with hue 0', () => {
    for (let channel = 0; channel <= 255; channel += 1) {
      const hex = `#${channel.toString(16).toUpperCase().padStart(2, '0').repeat(3)}`;
      const analysis = analyzePrimary(mustParse(hex));

      expect(analysis.isAchromatic).toBe(true);
      expect(analysis.oklch.c).toBeLessThan(ACHROMATIC_EPSILON);
      expect(analysis.oklch.h).toBe(0);
      expect(analysis.inGamut).toBe(true);
    }
  });

  it('keeps tinted grays chromatic instead of forcing zero chroma', () => {
    for (const hex of ['#FEFFFF', '#7D8C82', '#F0F7F2', '#0E1310']) {
      const analysis = analyzePrimary(mustParse(hex));
      expect(analysis.oklch.c).toBeGreaterThanOrEqual(ACHROMATIC_EPSILON);
      expect(analysis.isAchromatic).toBe(false);
    }
  });

  it('treats pure white and black as achromatic', () => {
    const white = analyzePrimary(mustParse('#FFFFFF'));
    const black = analyzePrimary(mustParse('#000000'));

    expect(white.isAchromatic).toBe(true);
    expect(white.oklch.h).toBe(0);
    expect(white.oklch.c).toBeLessThan(ACHROMATIC_EPSILON);
    expect(white.oklch.l).toBeCloseTo(1, 6);

    expect(black.isAchromatic).toBe(true);
    expect(black.oklch.h).toBe(0);
    expect(black.oklch.c).toBe(0);
    expect(black.oklch.l).toBe(0);
  });
});
