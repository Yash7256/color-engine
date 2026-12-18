import { describe, expect, it } from 'vitest';
import {
  formatOklch,
  parseColor,
  toCssString,
  toHex,
  toOklab,
  toOklch,
  toRgb,
  toRgb255,
  tryParseColor,
} from '../src/index.js';

describe('parseColor / tryParseColor', () => {
  it('parses CSS Color 4 strings', () => {
    expect(parseColor('#ff0000')).toMatchObject({ mode: 'rgb', r: 1, g: 0, b: 0 });
    expect(parseColor('oklch(45% 0.31 264)')).toMatchObject({ mode: 'oklch' });
    expect(parseColor('color(display-p3 1 0 0)')).toMatchObject({ mode: 'p3' });
    expect(tryParseColor('rebeccapurple')).toMatchObject({ mode: 'rgb' });
  });

  it('passes color objects through', () => {
    const input = { mode: 'rgb', r: 1, g: 0, b: 0 } as const;
    expect(parseColor(input)).toBe(input);
  });

  it('throws a TypeError for unparseable strings, returns undefined from tryParseColor', () => {
    expect(() => parseColor('not-a-color')).toThrow(TypeError);
    expect(() => parseColor('')).toThrow(TypeError);
    expect(tryParseColor('nope')).toBeUndefined();
  });
});

describe('toOklch / toOklab', () => {
  it('converts sRGB red to known OKLCH values', () => {
    const { l, c, h } = toOklch('#ff0000');
    expect(l).toBeCloseTo(0.627955, 5);
    expect(c).toBeCloseTo(0.257683, 5);
    expect(h).toBeCloseTo(29.23388, 4);
  });

  it('converts sRGB red to known OKLab values', () => {
    const { l, a, b } = toOklab('#ff0000');
    expect(l).toBeCloseTo(0.627955, 5);
    expect(a).toBeCloseTo(0.224863, 5);
    expect(b).toBeCloseTo(0.125846, 5);
  });

  it('handles achromatic colors and wide gamuts', () => {
    expect(toOklch('#ffffff').l).toBeCloseTo(1, 5);
    expect(toOklch('#ffffff').c).toBeCloseTo(0, 5);
    expect(toOklch('#000000')).toMatchObject({ l: 0, c: 0 });

    const p3 = toOklch('color(display-p3 1 0 0)');
    expect(p3.l).toBeCloseTo(0.648574, 5);
    expect(p3.c).toBeCloseTo(0.299485, 5);
    expect(p3.h).toBeCloseTo(28.958133, 4);
  });

  it('round-trips through OKLCH', () => {
    expect(toHex(toOklch('#123456'))).toBe('#123456');
  });
});

describe('toRgb / toRgb255 / toHex', () => {
  it('converts to 0–1 and 0–255 sRGB', () => {
    expect(toRgb('#663399')).toMatchObject({ mode: 'rgb', r: 0.4, g: 0.2, b: 0.6 });
    expect(toRgb255('#663399')).toEqual({ r: 102, g: 51, b: 153, alpha: 1 });
  });

  it('serializes hex, with alpha when translucent', () => {
    expect(toHex('rebeccapurple')).toBe('#663399');
    expect(toHex('rgb(255 0 0 / 50%)')).toBe('#ff000080');
    expect(toHex('color(display-p3 1 0 0)')).toBe('#ff0000');
  });
});

describe('formatOklch / toCssString', () => {
  it('formats rounded oklch() strings', () => {
    expect(formatOklch('#ff0000')).toBe('oklch(0.628 0.2577 29.2339)');
    expect(formatOklch('rgb(255 0 0 / 0.5)')).toBe('oklch(0.628 0.2577 29.2339 / 0.5)');
    expect(formatOklch('#000000')).toBe('oklch(0 0 0)');
  });

  it('serializes CSS Color 4', () => {
    expect(toCssString('oklch(45% 0.31 264)')).toBe('oklch(0.45 0.31 264)');
    expect(() => toCssString('bogus')).toThrow(TypeError);
  });
});
