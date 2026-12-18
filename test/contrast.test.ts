import { describe, expect, it } from 'vitest';
import {
  apcaContrast,
  deltaEOk,
  meetsWcag,
  relativeLuminance,
  wcagContrast,
  wcagLevelForRatio,
} from '../src/index.js';

describe('relativeLuminance (WCAG 2.x)', () => {
  it('matches known values', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ff0000')).toBeCloseTo(0.2126, 6);
    expect(relativeLuminance('#00ff00')).toBeCloseTo(0.7152, 6);
    expect(relativeLuminance('#0000ff')).toBeCloseTo(0.0722, 6);
  });
});

describe('wcagContrast', () => {
  it('matches published WCAG contrast ratios', () => {
    expect(wcagContrast('#000000', '#ffffff')).toBeCloseTo(21, 6);
    // #767676 on white is the canonical "just passes AA" gray: 4.54:1.
    expect(wcagContrast('#767676', '#ffffff')).toBeCloseTo(4.5422, 3);
    expect(wcagContrast('#ff0000', '#ffffff')).toBeCloseTo(3.9985, 3);
  });

  it('is symmetric and 1 for identical colors', () => {
    expect(wcagContrast('#123456', '#abcdef')).toBeCloseTo(wcagContrast('#abcdef', '#123456'), 10);
    expect(wcagContrast('#123456', '#123456')).toBeCloseTo(1, 10);
  });
});

describe('meetsWcag / wcagLevelForRatio', () => {
  it('applies AA/AAA thresholds for normal and large text', () => {
    expect(meetsWcag(4.5)).toBe(true);
    expect(meetsWcag(4.49)).toBe(false);
    expect(meetsWcag(3, { largeText: true })).toBe(true);
    expect(meetsWcag(7, { level: 'AAA' })).toBe(true);
    expect(meetsWcag(4.5, { level: 'AAA' })).toBe(false);
    expect(meetsWcag(4.5, { level: 'AAA', largeText: true })).toBe(true);
  });

  it('grades ratios', () => {
    expect(wcagLevelForRatio(7)).toBe('AAA');
    expect(wcagLevelForRatio(4.5)).toBe('AA');
    expect(wcagLevelForRatio(3, { largeText: true })).toBe('AA');
    expect(wcagLevelForRatio(2.9, { largeText: true })).toBe('fail');
  });
});

describe('apcaContrast (APCA 0.1.9)', () => {
  it('returns signed Lc, polarity-sensitive, text first', () => {
    // Reference values from the apca-w3 0.1.9 implementation.
    expect(apcaContrast('#000000', '#ffffff')).toBeCloseTo(106.04, 1);
    expect(apcaContrast('#ffffff', '#000000')).toBeCloseTo(-107.88, 1);
    expect(apcaContrast('#767676', '#ffffff')).toBeCloseTo(71.57, 1);
  });

  it('is 0 for identical colors', () => {
    expect(apcaContrast('#ff0000', '#ff0000')).toBe(0);
  });

  it('composites translucent text over the background', () => {
    // 50% black over white blends to #808080 (128,128,128).
    expect(apcaContrast('rgb(0 0 0 / 0.5)', '#ffffff')).toBeCloseTo(
      apcaContrast('#808080', '#ffffff'),
      6,
    );
    expect(apcaContrast('rgb(0 0 0 / 0.5)', '#ffffff')).toBeLessThan(
      apcaContrast('#000000', '#ffffff'),
    );
  });
});

describe('deltaEOk', () => {
  it('is 0 for identical colors and 1 between black and white', () => {
    expect(deltaEOk('#123456', '#123456')).toBe(0);
    expect(deltaEOk('#000000', '#ffffff')).toBeCloseTo(1, 5);
  });

  it('is symmetric and grows with perceptual distance', () => {
    const near = deltaEOk('#ff0000', '#fe0000');
    const far = deltaEOk('#ff0000', '#0000ff');
    expect(near).toBeLessThan(0.01);
    expect(far).toBeGreaterThan(near);
    expect(deltaEOk('#ff0000', '#0000ff')).toBeCloseTo(deltaEOk('#0000ff', '#ff0000'), 10);
  });
});
