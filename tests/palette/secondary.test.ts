import { describe, expect, it } from 'vitest';
import { PALETTE_CONSTANTS } from '../../src/palette/constants';
import { deriveSecondary } from '../../src/palette/secondary';
import { hexToOklch } from '../../src/core/color-conversion';
import { maxChromaAt } from '../../src/core/gamut-mapping';

interface TableRow {
  primary: string;
  l: number;
  c: number;
  h: number;
  sP: number;
  hS: number;
  lS: number;
  sS: number;
  cS: number;
  hex: string;
}

const rows: TableRow[] = [
  {
    primary: '#6750A4',
    l: 0.4955,
    c: 0.1305,
    h: 293.71,
    sP: 0.4758,
    hS: 323.71,
    lS: 0.4955,
    sS: 0.4282,
    cS: 0.0999,
    hex: '#7D4D82',
  },
  {
    primary: '#3B82F6',
    l: 0.6231,
    c: 0.188,
    h: 259.81,
    sP: 0.9227,
    hS: 289.81,
    lS: 0.6231,
    sS: 0.8305,
    cS: 0.1822,
    hex: '#886EEB',
  },
  {
    primary: '#E50914',
    l: 0.5814,
    c: 0.2349,
    h: 27.99,
    sP: 0.9883,
    hS: 57.99,
    lS: 0.5814,
    sS: 0.8895,
    cS: 0.1238,
    hex: '#B06522',
  },
  {
    primary: '#1DB954',
    l: 0.6888,
    c: 0.187,
    h: 148.92,
    sP: 0.96,
    hS: 178.92,
    lS: 0.6888,
    sS: 0.864,
    cS: 0.1088,
    hex: '#3AB19C',
  },
  {
    primary: '#FF9900',
    l: 0.772,
    c: 0.1738,
    h: 64.55,
    sP: 1,
    hS: 94.55,
    lS: 0.75,
    sS: 0.9,
    cS: 0.1385,
    hex: '#CAAC31',
  },
  {
    primary: '#FFFF00',
    l: 0.968,
    c: 0.211,
    h: 109.77,
    sP: 1,
    hS: 139.77,
    lS: 0.75,
    sS: 0.9,
    cS: 0.2162,
    hex: '#55CD32',
  },
  {
    primary: '#4A154B',
    l: 0.3065,
    c: 0.1083,
    h: 327.06,
    sP: 0.669,
    hS: 357.06,
    lS: 0.45,
    sS: 0.6021,
    cS: 0.1106,
    hex: '#833756',
  },
  {
    primary: '#7D8C82',
    l: 0.6249,
    c: 0.0229,
    h: 156.5,
    sP: 0.1522,
    hS: 186.5,
    lS: 0.6249,
    sS: 0.137,
    cS: 0.015,
    hex: '#7E8B89',
  },
];

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

describe('deriveSecondary reference table (angle 30, cw)', () => {
  for (const row of rows) {
    it(`derives ${row.primary}`, () => {
      const result = deriveSecondary(
        { hex: row.primary, l: row.l, c: row.c, h: row.h, isAchromatic: false },
        30,
        'cw',
      );
      expect(result.mirrored).toBe(false);
      expect(result.relativeSaturation).toBeCloseTo(row.sP, 3);
      expect(result.intended).not.toBeNull();
      expect(result.intended?.l).toBeCloseTo(row.lS, 3);
      expect(result.intended?.h).toBeCloseTo(row.hS, 1);
      expect(result.intended?.c).toBeCloseTo(row.cS, 3);
      for (let i = 0; i < 3; i += 1) {
        expect(Math.abs(channel(result.hex, i) - channel(row.hex, i))).toBeLessThanOrEqual(1);
      }
    });
  }
});

describe('deriveSecondary mirrored achromatic primaries', () => {
  it.each(['#808080', '#FFFFFF', '#000000'])('mirrors %s', (hex) => {
    const parsed = hexToOklch(hex);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('parse failed');
    const result = deriveSecondary(
      { hex, l: parsed.value.l, c: parsed.value.c, h: parsed.value.h, isAchromatic: true },
      30,
      'cw',
    );
    expect(result).toEqual({ mirrored: true, hex, relativeSaturation: 0, intended: null });
  });

  it('mirrors a zero-chroma primary even when not flagged achromatic', () => {
    const result = deriveSecondary(
      { hex: '#808080', l: 0.6, c: 0, h: 0, isAchromatic: false },
      30,
      'cw',
    );
    expect(result.mirrored).toBe(true);
    expect(result.hex).toBe('#808080');
    expect(result.intended).toBeNull();
  });
});

describe('deriveSecondary direction, angle and clamps', () => {
  it('ccw rotation for #6750A4 gives intended hue 263.71', () => {
    const result = deriveSecondary(
      { hex: '#6750A4', l: 0.4955, c: 0.1305, h: 293.71, isAchromatic: false },
      30,
      'ccw',
    );
    expect(result.intended?.h).toBeCloseTo(263.71, 1);
  });

  it('angle 45 for #6750A4 gives intended hue 338.71', () => {
    const result = deriveSecondary(
      { hex: '#6750A4', l: 0.4955, c: 0.1305, h: 293.71, isAchromatic: false },
      45,
      'cw',
    );
    expect(result.intended?.h).toBeCloseTo(338.71, 1);
  });

  it('clamps lS to SECONDARY_LIGHTNESS_MIN for l=0.1', () => {
    const result = deriveSecondary(
      { hex: '#000000', l: 0.1, c: 0.1, h: 200, isAchromatic: false },
      30,
      'cw',
    );
    expect(result.intended?.l).toBe(PALETTE_CONSTANTS.SECONDARY_LIGHTNESS_MIN);
  });

  it('clamps lS to SECONDARY_LIGHTNESS_MAX for l=0.99', () => {
    const result = deriveSecondary(
      { hex: '#FFFFFF', l: 0.99, c: 0.1, h: 200, isAchromatic: false },
      30,
      'cw',
    );
    expect(result.intended?.l).toBe(PALETTE_CONSTANTS.SECONDARY_LIGHTNESS_MAX);
  });

  it('clamps secondary saturation up to SAT_MIN for low-saturation primaries', () => {
    const result = deriveSecondary(
      { hex: '#808080', l: 0.5, c: 0.008, h: 90, isAchromatic: false },
      30,
      'cw',
    );
    expect(result.mirrored).toBe(false);
    expect(result.intended?.c).toBeCloseTo(PALETTE_CONSTANTS.SAT_MIN * maxChromaAt(0.5, 120), 3);
  });
});
