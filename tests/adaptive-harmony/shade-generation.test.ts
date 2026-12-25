import { describe, expect, it } from 'vitest';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment';
import { generateShades } from '../../src/adaptive-harmony/shade-generation';
import {
  ANCHOR_LIGHTNESS,
  DARK_CHROMA_TRUST_HI,
  DARK_CHROMA_TRUST_LO,
  SHADES,
} from '../../src/adaptive-harmony/constants';
import type { Shade } from '../../src/adaptive-harmony/constants';
import { hexToOklch } from '../../src/core/color-conversion';
import { oklabDistance } from '../../src/core/color-math';
import { parseHex } from '../../src/core/color-parser';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';

const HEX_RE = /^#[0-9A-F]{6}$/;

function mustParse(hex: string) {
  const result = parseHex(hex);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`parse failed for ${hex}`);
  }
  return result.value;
}

function build(hex: string, slot: Shade) {
  const parsed = mustParse(hex);
  const analysis = analyzePrimary(parsed);
  const scale = generateShades(parsed, analysis, slot);
  return { parsed, analysis, scale };
}

function expectMonotonicLightness(scale: ReturnType<typeof generateShades>): void {
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = SHADES[index - 1];
    const curr = SHADES[index];
    if (prev === undefined || curr === undefined) {
      throw new Error('Missing shade index');
    }
    expect(scale[curr].oklch.l).toBeLessThan(scale[prev].oklch.l);
  }
}

describe('generateShades', () => {
  it('returns the primary untouched at its slot', () => {
    const { parsed, analysis, scale } = build('#6750A4', 700);

    expect(scale[700].hex).toBe(parsed.normalized);
    expect(scale[700].oklch).not.toBe(analysis.oklch);
    expect(scale[700].oklch).toEqual(analysis.oklch);

    // Ensure we didn't mutate/replace the analysis object.
    expect(scale[700].oklch.l).toBe(analysis.oklch.l);
    expect(scale[700].oklch.c).toBe(analysis.oklch.c);
    expect(scale[700].oklch.h).toBe(analysis.oklch.h);
  });

  it('keeps computed lightness monotonic across the scale', () => {
    const { scale } = build('#6750A4', 700);
    expectMonotonicLightness(scale);
  });

  it('hits endpoints from the primary position', () => {
    const { analysis, scale } = build('#6750A4', 700);
    const kLight =
      (ANCHOR_LIGHTNESS[50] - analysis.oklch.l) / (ANCHOR_LIGHTNESS[50] - ANCHOR_LIGHTNESS[700]);
    const kDark =
      (ANCHOR_LIGHTNESS[950] - analysis.oklch.l) / (ANCHOR_LIGHTNESS[950] - ANCHOR_LIGHTNESS[700]);

    expect(scale[50].oklch.l).toBeCloseTo(
      analysis.oklch.l + (ANCHOR_LIGHTNESS[50] - ANCHOR_LIGHTNESS[700]) * kLight,
      12,
    );
    expect(scale[950].oklch.l).toBeCloseTo(
      analysis.oklch.l + (ANCHOR_LIGHTNESS[950] - ANCHOR_LIGHTNESS[700]) * kDark,
      12,
    );
    expect(scale[50].oklch.l).toBeGreaterThan(scale[100].oklch.l);
    expect(scale[950].oklch.l).toBeLessThan(scale[900].oklch.l);
  });

  it('keeps hue constant across generated shades', () => {
    const { analysis, scale } = build('#6750A4', 700);
    for (const shade of SHADES) {
      if (shade === 700) continue;
      expect(scale[shade].oklch.h).toBe(analysis.oklch.h);
    }
  });

  it('produces grayscale shades for a neutral primary', () => {
    const { scale } = build('#808080', 600);
    for (const shade of SHADES) {
      expect(scale[shade].hex).toMatch(HEX_RE);
      expect(scale[shade].oklch.c).toBeLessThan(0.01);
      expect(scale[shade].oklch.h).toBe(0);
    }
    expectMonotonicLightness(scale);
  });

  it('generates valid HEX for every shade', () => {
    const { scale } = build('#6750A4', 700);
    for (const shade of SHADES) {
      expect(scale[shade].hex).toMatch(HEX_RE);
    }
  });

  it('is deterministic', () => {
    const a = build('#6750A4', 700).scale;
    const b = build('#6750A4', 700).scale;
    expect(a).toEqual(b);
  });

  it('handles edge slots 50 and 950', () => {
    const light = build('#F4EEFF', 50);
    expect(light.scale[50].hex).toBe(light.parsed.normalized);
    expect(light.scale[50].oklch).not.toBe(light.analysis.oklch);
    expect(light.scale[50].oklch).toEqual(light.analysis.oklch);
    expectMonotonicLightness(light.scale);
    for (const shade of SHADES) {
      if (shade !== 50) {
        expect(light.scale[shade].oklch.h).toBe(light.analysis.oklch.h);
      }
      expect(light.scale[shade].hex).toMatch(HEX_RE);
    }

    const dark = build('#1A1025', 950);
    expect(dark.scale[950].hex).toBe(dark.parsed.normalized);
    expect(dark.scale[950].oklch).not.toBe(dark.analysis.oklch);
    expect(dark.scale[950].oklch).toEqual(dark.analysis.oklch);
    expectMonotonicLightness(dark.scale);
    for (const shade of SHADES) {
      if (shade !== 950) {
        expect(dark.scale[shade].oklch.h).toBe(dark.analysis.oklch.h);
      }
      expect(dark.scale[shade].hex).toMatch(HEX_RE);
    }
  });

  it('works for the test color set', () => {
    // Slots chosen as natural positions for each color.
    const cases: Array<[string, Shade]> = [
      ['#6750A4', 700],
      ['#D0BCFF', 300],
      ['#FF0000', 500],
      ['#00FF00', 200],
      ['#0000FF', 700],
      ['#808080', 600],
      ['#FFFFFF', 50],
      ['#000000', 950],
      ['#1A1A1A', 950],
      ['#F5F5F5', 50],
    ];

    for (const [hex, slot] of cases) {
      const { parsed, analysis, scale } = build(hex, slot);
      expect(scale[slot].hex).toBe(parsed.normalized);
      expect(scale[slot].oklch).not.toBe(analysis.oklch);
      expect(scale[slot].oklch).toEqual(analysis.oklch);
      expectMonotonicLightness(scale);

      for (const shade of SHADES) {
        expect(scale[shade].hex).toMatch(HEX_RE);
        expect(Number.isFinite(scale[shade].oklch.l)).toBe(true);
        expect(Number.isFinite(scale[shade].oklch.c)).toBe(true);
        expect(Number.isFinite(scale[shade].oklch.h)).toBe(true);
        expect(scale[shade].oklch.c).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('matches the #6750A4 regression lightness values (tolerance 0.002)', () => {
    const { scale } = build('#6750A4', 700);
    const expected: Partial<Record<Shade, number>> = {
      50: 0.97,
      100: 0.941,
      200: 0.892,
      300: 0.835,
      400: 0.757,
      500: 0.68,
      600: 0.592,
      800: 0.38,
      900: 0.264,
      950: 0.18,
    };

    for (const [shadeKey, target] of Object.entries(expected)) {
      const shade = Number(shadeKey) as Shade;
      expect(Math.abs(scale[shade].oklch.l - target)).toBeLessThanOrEqual(0.002);
    }

    // Slot is the true parsed primary (exact), not a generated approximation.
    const parsed = hexToOklch('#6750A4');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('parse failed');
    expect(scale[700].oklch).toEqual(parsed.value);
  });

  it('freezes the scale, every entry, and every OKLCH object', () => {
    const { scale } = build('#6750A4', 700);
    expect(Object.isFrozen(scale)).toBe(true);
    for (const shade of SHADES) {
      expect(Object.isFrozen(scale[shade])).toBe(true);
      expect(Object.isFrozen(scale[shade].oklch)).toBe(true);
      expect(() => {
        (scale[shade].oklch as { c: number }).c = 0;
      }).toThrow(TypeError);
    }
  });

  it('leaves inputs unchanged and keeps outputs independent of the analysis object', () => {
    const parsed = mustParse('#6750A4');
    const analysis = analyzePrimary(parsed);
    const snapshot = JSON.stringify({ parsed, analysis });
    const scale = generateShades(parsed, analysis, 700);
    expect(JSON.stringify({ parsed, analysis })).toBe(snapshot);

    const originalL = analysis.oklch.l;
    (analysis.oklch as { l: number }).l = 0.1;
    expect(scale[700].oklch.l).toBe(originalL);
    expect(generateShades(parsed, analysis, 700)[700].oklch.l).toBe(0.1);
  });

  it('damps derived chroma for very dark primaries but keeps slot exact and lightness rescaled', () => {
    // #000100 is a dark near-black blue (L ~ 0.058, C ~ 0.02). Damping should
    // collapse derived chroma toward 0 while preserving the slot identity.
    const dark = build('#000100', 950);
    expect(dark.scale[950].hex).toBe(dark.parsed.normalized);
    expect(dark.scale[950].oklch).toEqual(dark.analysis.oklch);

    // Derived shades: chroma should be near-zero (trust is 0 below DARK_CHROMA_TRUST_LO for L=0.058).
    for (const shade of SHADES) {
      if (shade === 950) continue;
      expect(dark.scale[shade].oklch.c).toBeLessThan(0.002);
    }

    // Slot is unchanged (identity) so distance at slot is the lightness delta vs pure black.
    const base = build('#000000', 950);
    expect(oklabDistance(dark.scale[950].oklch, base.scale[950].oklch)).toBeGreaterThan(0.05);
    // But derived chroma is suppressed (no amplified tint).
    expect(dark.scale[500].oklch.c).toBeLessThan(0.002);
  });

  it('does not change scales for primaries at/above DARK_CHROMA_TRUST_HI (L >= 0.20)', () => {
    // #6750A4 has L ~ 0.496, well above 0.20, so result must match the undamped formula.
    const { analysis, scale } = build('#6750A4', 700);
    const primaryL = analysis.oklch.l;
    const slot: Shade = 700;
    expect(primaryL).toBeGreaterThanOrEqual(DARK_CHROMA_TRUST_HI);

    const expectShade = (shade: Shade, end: 50 | 950) => {
      const k =
        (ANCHOR_LIGHTNESS[end] - primaryL) / (ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot]);
      const expectedL = primaryL + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k;
      expect(scale[shade].oklch.l).toBeCloseTo(expectedL, 12);
    };
    expectShade(50, 50);
    expectShade(200, 50);
    expectShade(800, 950);
    expectShade(950, 950);
  });

  it('dark-chroma trust constants are ordered and within (0,1) range', () => {
    expect(DARK_CHROMA_TRUST_LO).toBeGreaterThan(0);
    expect(DARK_CHROMA_TRUST_LO).toBeLessThan(DARK_CHROMA_TRUST_HI);
    expect(DARK_CHROMA_TRUST_HI).toBeLessThanOrEqual(0.2);
  });

  it('applies partial dark-chroma trust for primaries between LO and HI', () => {
    // #1A1025 has L ~0.198 (between 0.10 and 0.20) so trust is in (0,1).
    const mid = build('#1A1025', 950);
    expect(mid.analysis.oklch.l).toBeGreaterThan(DARK_CHROMA_TRUST_LO);
    expect(mid.analysis.oklch.l).toBeLessThan(DARK_CHROMA_TRUST_HI);
    // Derived chroma should be reduced but not fully zeroed.
    const derived = mid.scale[500];
    expect(derived.oklch.c).toBeGreaterThan(0);
    // weight ratio 500/950 = 2.0 capped to 1.5 => primaryC*1.5; partial trust pulls below that.
    expect(derived.oklch.c).toBeLessThan(mid.analysis.oklch.c * 1.5);
  });

  it('uses the exact C1 smoothstep trust value for mid-dark primaries', () => {
    // #090C0A has L ~ 0.15001 (t ~ 0.5001 in [0.10, 0.20]) and low chroma,
    // so gamut fitting does not mask the trust factor at shade 500.
    const mid = build('#090C0A', 950);
    const t = Math.min(
      1,
      Math.max(
        0,
        (mid.analysis.oklch.l - DARK_CHROMA_TRUST_LO) /
          (DARK_CHROMA_TRUST_HI - DARK_CHROMA_TRUST_LO),
      ),
    );
    const trust = t * t * (3 - 2 * t);
    expect(t).toBeGreaterThan(0.49);
    expect(t).toBeLessThan(0.51);
    const expectedC = adjustChroma(mid.analysis.oklch.c * trust, 950, 500, false);
    expect(mid.scale[500].oklch.c).toBeCloseTo(expectedC, 6);
  });

  it('keeps very-dark 0..4 neighborhood close to #000000 in derived chroma (slot lightness preserved)', () => {
    // Slot hex/oklch is preserved by contract, so the slot shade carries an
    // unavoidable lightness delta (e.g. #040404 L=0.1067 vs #000000 L=0).
    // This guard asserts the chroma-damping effect: derived shades stay near
    // neutral (chroma delta small) and the non-slot distance is bounded.
    const base = build('#000000', 950);
    const vals = [0, 1, 2, 3, 4];
    let maxNonSlotDist = 0;
    let maxChromaDelta = 0;
    for (const r of vals)
      for (const g of vals)
        for (const b of vals) {
          const hex =
            '#' + [r, g, b].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
          const d = build(hex, 950);
          for (const shade of SHADES) {
            const dc = Math.abs(d.scale[shade].oklch.c - base.scale[shade].oklch.c);
            if (dc > maxChromaDelta) maxChromaDelta = dc;
            if (shade === 950) continue;
            const dist = oklabDistance(d.scale[shade].oklch, base.scale[shade].oklch);
            if (dist > maxNonSlotDist) maxNonSlotDist = dist;
          }
        }
    // Derived chroma is fully damped (max L ~0.107, trust <= 0.008);
    // the only larger chroma delta is the preserved slot's exact input chroma.
    expect(maxChromaDelta).toBeLessThanOrEqual(0.035);
    // Derived-shade distance is dominated by rescaled lightness, not chroma.
    expect(maxNonSlotDist).toBeLessThanOrEqual(0.1);
  });

  it('stability guard: 5x5x5 neighborhoods around #000000 and #FFFFFF (max-over-shades distance)', () => {
    // Slot shade is identity-preserved (exact input). For near-black colors the
    // input's own lightness differs from #000000 (e.g. #040404 L=0.10668, C=0),
    // so the slot-shade total OKLab distance is that lightness delta by contract,
    // not chroma instability. Dark-end damping removes chroma-driven instability.
    // The #000000 neighborhood total bound is 0.11 (lightness identity of slot);
    // chroma delta bound is 0.035 (slot keeps its own small C; derived shades ~0).
    const checkNeighborhood = (baseHex: string, lo: number, hi: number) => {
      const base = build(baseHex, getShadePosition(analyzePrimary(mustParse(baseHex)).oklch.l));
      const vals: number[] = [];
      for (let v = lo; v <= hi; v += 1) vals.push(v);
      let maxDist = 0;
      let maxChromaDelta = 0;
      let maxNonSlotChromaDelta = 0;
      for (const r of vals)
        for (const g of vals)
          for (const b of vals) {
            const hex =
              '#' + [r, g, b].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
            const parsed = mustParse(hex);
            const analysis = analyzePrimary(parsed);
            const slot = getShadePosition(analysis.oklch.l);
            const scale = generateShades(parsed, analysis, slot);
            for (const shade of SHADES) {
              const dist = oklabDistance(base.scale[shade].oklch, scale[shade].oklch);
              const dc = Math.abs(base.scale[shade].oklch.c - scale[shade].oklch.c);
              if (dist > maxDist) maxDist = dist;
              if (dc > maxChromaDelta) maxChromaDelta = dc;
              if (shade !== slot && dc > maxNonSlotChromaDelta) maxNonSlotChromaDelta = dc;
            }
          }
      return { maxDist, maxChromaDelta, maxNonSlotChromaDelta };
    };

    const black = checkNeighborhood('#000000', 0, 4);
    // Chroma-driven instability removed (derived shades near-zero chroma).
    expect(black.maxNonSlotChromaDelta).toBeLessThanOrEqual(0.01);
    // Total includes preserved-slot identity lightness (0.10668 for #040404).
    // This exceeds 0.03 because the slot keeps its exact input lightness by contract.
    expect(black.maxDist).toBeLessThanOrEqual(0.11);

    const white = checkNeighborhood('#FFFFFF', 251, 255);
    expect(white.maxDist).toBeLessThanOrEqual(0.03);
    expect(white.maxChromaDelta).toBeLessThanOrEqual(0.03);
  });
});
