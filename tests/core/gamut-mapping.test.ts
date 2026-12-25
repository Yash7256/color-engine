import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment';
import { ANCHOR_LIGHTNESS } from '../../src/adaptive-harmony/constants';
import type { Shade } from '../../src/adaptive-harmony/constants';
import { hexToOklch, oklchToHex } from '../../src/core/color-conversion';
import { parseHex } from '../../src/core/color-parser';
import type { OKLCH } from '../../src/core/color-types';
import {
  GAMUT_FIT_TOLERANCE,
  MAX_CHROMA_CAP,
  fitChromaToGamut,
  isInGamut,
  maxChromaAt,
} from '../../src/core/gamut-mapping';

interface IncreaseCase {
  hex: string;
  slot: number;
  shade: number;
  intendedC: number;
  oldFinalC: number;
}

const increaseCases = (
  JSON.parse(
    readFileSync(new URL('../acceptance/chroma-increase-cases.json', import.meta.url), 'utf8'),
  ) as { cases: IncreaseCase[] }
).cases;

function intendedFor(hex: string, slot: Shade, shade: Shade): OKLCH {
  const parsedResult = parseHex(hex);
  if (!parsedResult.ok) throw new Error(parsedResult.error.message);
  const parsed = parsedResult.value;
  const analysis = analyzePrimary(parsed);
  const end = shade < slot ? 50 : 950;
  const denominator = ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot];
  const k = (ANCHOR_LIGHTNESS[end] - analysis.oklch.l) / denominator;
  return {
    l: analysis.oklch.l + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k,
    c: adjustChroma(analysis.oklch.c, slot, shade, analysis.isAchromatic),
    h: analysis.oklch.h,
  };
}

describe('gamut-mapping', () => {
  it('exports the documented tolerance and search cap', () => {
    expect(GAMUT_FIT_TOLERANCE).toBe(1e-6);
    expect(MAX_CHROMA_CAP).toBe(0.5);
  });

  it('leaves in-gamut colors unchanged, with bit-identical L and h', () => {
    const inGamut = [
      { l: 0.6, c: 0.1, h: 30 },
      { l: 0.9, c: 0.02, h: 200 },
      { l: 0.2, c: 0.03, h: 300 },
      { l: 0.5, c: 0, h: 123 },
      { l: 0.5, c: 0, h: 720 },
    ];

    for (const color of inGamut) {
      expect(isInGamut(color)).toBe(true);
      const fitted = fitChromaToGamut(color);
      expect(fitted).not.toBe(color);
      expect(fitted.l).toBe(color.l);
      expect(fitted.h).toBe(color.h);
      expect(fitted.c).toBe(color.c);
      expect(isInGamut(fitted)).toBe(true);
    }
  });

  it('brings out-of-gamut colors back in gamut while preserving L and h', () => {
    const cases = [
      { l: 0.8, c: 0.4, h: 150 },
      { l: 0.6, c: 0.35, h: 30 },
      { l: 0.5, c: 0.3, h: 264 },
      { l: 0.2, c: 0.2, h: 250 },
      { l: 0.9, c: 0.2, h: 100 },
    ];

    for (const color of cases) {
      expect(isInGamut(color)).toBe(false);
      const fitted = fitChromaToGamut(color);
      expect(fitted.l).toBe(color.l);
      expect(fitted.h).toBe(color.h);
      expect(fitted.c).toBeGreaterThanOrEqual(0);
      expect(fitted.c).toBeLessThan(color.c);
      expect(isInGamut(fitted)).toBe(true);
    }
  });

  it('returns exact first-exit chroma values', () => {
    expect(maxChromaAt(0.5, 0)).toBe(0.20269711639297236);
    expect(maxChromaAt(0.5, 123)).toBe(0.12267427099946948);
    expect(maxChromaAt(0.49, 264)).toBe(0.284165508221791);
    expect(maxChromaAt(1 - 1e-9, 0)).toBe(9.989999999999999e-7);
    expect(maxChromaAt(0.27362601280266624, 264.1614539215107)).toBe(0.167134810442109);
  });

  it('pins low-lightness first exits that depend on derivative root ordering', () => {
    expect(maxChromaAt(0.001, 18)).toBe(0.019332310403945927);
    expect(maxChromaAt(0.001, 0)).toBe(0.020752640694116392);
    expect(maxChromaAt(0.003, 209)).toBe(0.020004818146199706);
    expect(maxChromaAt(0.011, 131)).toBe(0.011061731349144554);
  });

  it('finds a maximal first exit (C + 2*tolerance is out of gamut)', () => {
    for (const { l, h } of [
      { l: 0.8, h: 150 },
      { l: 0.6, h: 30 },
      { l: 0.5, h: 264 },
      { l: 0.4, h: 330 },
      { l: 0.7, h: 100 },
    ]) {
      const c = maxChromaAt(l, h);
      expect(c).toBeGreaterThan(0);
      expect(isInGamut({ l, c, h })).toBe(true);
      expect(isInGamut({ l, c: c + 2 * GAMUT_FIT_TOLERANCE, h })).toBe(false);
    }
  });

  it('is monotone and continuous in the input chroma', () => {
    for (const [l, h] of [
      [0.5, 0],
      [0.3, 264],
      [0.8, 150],
    ] as Array<[number, number]>) {
      let previous = 0;
      for (let index = 0; index <= 500; index += 1) {
        const c = index / 1000;
        const fitted = fitChromaToGamut({ l, c, h });
        expect(fitted.c).toBeGreaterThanOrEqual(previous);
        expect(fitted.c - previous).toBeLessThanOrEqual(0.001 + 1e-12);
        previous = fitted.c;
      }
    }
  });

  it('is idempotent', () => {
    for (const color of [
      { l: 0.5, c: 0.4, h: 264 },
      { l: 0.9, c: 0.02, h: 200 },
      { l: 1 - 1e-9, c: 0.3, h: 0 },
    ]) {
      const once = fitChromaToGamut(color);
      expect(fitChromaToGamut(once)).toEqual(once);
    }
  });

  it('sweeps hue 0-360 at several lightness values with no NaN and in-gamut results', () => {
    for (const l of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      for (let h = 0; h <= 360; h += 1) {
        const c = maxChromaAt(l, h);
        expect(Number.isFinite(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);

        const fitted = fitChromaToGamut({ l, c: 0.4, h });
        expect(Number.isFinite(fitted.l)).toBe(true);
        expect(Number.isFinite(fitted.c)).toBe(true);
        expect(Number.isFinite(fitted.h)).toBe(true);
        expect(fitted.l).toBe(l);
        expect(fitted.h).toBe(h);
        expect(isInGamut(fitted)).toBe(true);
      }
    }
  });

  it('returns C = 0 for lightness endpoints and out-of-range lightness', () => {
    expect(maxChromaAt(0, 120)).toBe(0);
    expect(maxChromaAt(1, 120)).toBe(0);
    expect(maxChromaAt(-0.1, 120)).toBe(0);
    expect(maxChromaAt(1.1, 120)).toBe(0);

    expect(fitChromaToGamut({ l: 0, c: 0.2, h: 40 })).toEqual({ l: 0, c: 0, h: 40 });
    expect(fitChromaToGamut({ l: 1, c: 0.2, h: 40 })).toEqual({ l: 1, c: 0, h: 40 });
    expect(fitChromaToGamut({ l: -0.5, c: 0.2, h: 40 })).toEqual({ l: -0.5, c: 0, h: 40 });
    expect(fitChromaToGamut({ l: 2, c: 0.2, h: 40 })).toEqual({ l: 2, c: 0, h: 40 });
  });

  it('handles non-finite and negative inputs defensively', () => {
    expect(maxChromaAt(Number.NaN, 0)).toBe(0);
    expect(maxChromaAt(0.5, Number.NaN)).toBe(0);
    expect(maxChromaAt(Number.POSITIVE_INFINITY, 0)).toBe(0);
    expect(maxChromaAt(0.5, Number.POSITIVE_INFINITY)).toBe(0);

    expect(isInGamut({ l: Number.NaN, c: 0.1, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0.5, c: Number.NaN, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0.5, c: 0.1, h: Number.NaN })).toBe(false);
    expect(isInGamut({ l: Number.POSITIVE_INFINITY, c: 0.1, h: 0 })).toBe(false);
    expect(isInGamut({ l: Number.NaN, c: 0, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0.5, c: 0, h: Number.NaN })).toBe(false);
    expect(isInGamut({ l: 0.5, c: 0, h: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isInGamut({ l: Number.POSITIVE_INFINITY, c: 0, h: 0 })).toBe(false);
    expect(isInGamut({ l: Number.NaN, c: Number.NaN, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0.5, c: -0.1, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0, c: 0.1, h: 0 })).toBe(false);
    expect(isInGamut({ l: 1, c: 0.1, h: 0 })).toBe(false);
    expect(isInGamut({ l: 0, c: 0, h: 0 })).toBe(true);
    expect(isInGamut({ l: 0.5, c: maxChromaAt(0.5, 0), h: 0 })).toBe(true);

    expect(fitChromaToGamut({ l: Number.NaN, c: 0.2, h: 10 })).toEqual({
      l: Number.NaN,
      c: 0,
      h: 10,
    });
    expect(fitChromaToGamut({ l: 0.5, c: Number.NaN, h: 720 })).toEqual({ l: 0.5, c: 0, h: 720 });
    expect(fitChromaToGamut({ l: 0.5, c: Number.POSITIVE_INFINITY, h: 90 })).toEqual({
      l: 0.5,
      c: 0,
      h: 90,
    });
    expect(fitChromaToGamut({ l: 0.5, c: -1, h: 90 })).toEqual({ l: 0.5, c: 0, h: 90 });

    const negativeZero = { l: 0.5, c: -0, h: 90 };
    const fitted = fitChromaToGamut(negativeZero);
    expect(Object.is(fitted.c, -0)).toBe(true);
    expect(fitted).not.toBe(negativeZero);
  });

  it('keeps hue unchanged (no hue shift) while fitting chroma', () => {
    const fitted = fitChromaToGamut({ l: 0.7, c: 0.2, h: 390 });
    expect(fitted.h).toBe(390);
    expect(fitted.l).toBe(0.7);
  });

  it('fits real parsed colors without changing L or h', () => {
    for (const hex of ['#6750A4', '#FF0000', '#00FF00', '#0000FF', '#808080']) {
      const parsed = hexToOklch(hex);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error('parse failed');
      const fitted = fitChromaToGamut(parsed.value);
      expect(fitted.l).toBe(parsed.value.l);
      expect(fitted.h).toBe(parsed.value.h);
      expect(fitted.c).toBeLessThanOrEqual(parsed.value.c + 1e-12);
      expect(isInGamut(fitted)).toBe(true);
      expect(oklchToHex(fitted)).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('never increases chroma for #00024E slot 950 shade 900', () => {
    const intended = intendedFor('#00024E', 950, 900);
    const fitted = fitChromaToGamut(intended);
    expect(fitted.c).toBe(0.167134810442109);
    expect(fitted.c).toBeLessThan(intended.c);
    expect(fitted.c).toBeLessThan(0.18939772248268127);
    expect(fitted.l).toBe(intended.l);
    expect(fitted.h).toBe(intended.h);
    expect(isInGamut(fitted)).toBe(true);
  });

  it('never increases chroma for the first 50 recorded sweep cases', () => {
    expect(increaseCases).toHaveLength(50);
    for (const item of increaseCases) {
      const intended = intendedFor(item.hex, item.slot as Shade, item.shade as Shade);
      expect(intended.c).toBeCloseTo(item.intendedC, 12);
      const fitted = fitChromaToGamut(intended);
      expect(fitted.c).toBeLessThanOrEqual(intended.c + 1e-12);
      expect(fitted.c).toBeLessThan(item.oldFinalC);
      expect(fitted.l).toBe(intended.l);
      expect(fitted.h).toBe(intended.h);
      expect(isInGamut(fitted)).toBe(true);
      expect(fitChromaToGamut(fitted)).toEqual(fitted);
    }
  });
});
