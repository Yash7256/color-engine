import { describe, expect, it } from 'vitest';
import { mixOklch, paletteSteps } from '../src/index.js';

describe('mixOklch', () => {
  it('interpolates endpoints and the OKLCH midpoint', () => {
    expect(mixOklch('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixOklch('#000000', '#ffffff', 1)).toBe('#ffffff');
    // OKLCH L = 0.5 gray in sRGB.
    expect(mixOklch('#000000', '#ffffff', 0.5)).toBe('#636363');
    expect(mixOklch('#000000', '#ffffff')).toBe('#636363');
  });

  it('rejects positions outside 0–1', () => {
    expect(() => mixOklch('#000', '#fff', -0.1)).toThrow(RangeError);
    expect(() => mixOklch('#000', '#fff', 1.1)).toThrow(RangeError);
    expect(() => mixOklch('#000', '#fff', Number.NaN)).toThrow(RangeError);
  });
});

describe('paletteSteps', () => {
  it('builds inclusive, evenly spaced gradients', () => {
    const steps = paletteSteps('#000000', '#ffffff', 3);
    expect(steps).toEqual(['#000000', '#636363', '#ffffff']);
    expect(paletteSteps('#ff0000', '#0000ff', 5)).toHaveLength(5);
  });

  it('rejects invalid step counts', () => {
    expect(() => paletteSteps('#000', '#fff', 1)).toThrow(RangeError);
    expect(() => paletteSteps('#000', '#fff', 2.5)).toThrow(RangeError);
  });
});
