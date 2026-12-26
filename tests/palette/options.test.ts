import { describe, expect, it } from 'vitest';
import { ColorEngineError } from '../../src/adaptive-harmony/errors';
import { normalizePaletteOptions } from '../../src/palette/options';

function invalidOptionsCode(options: unknown): string {
  try {
    normalizePaletteOptions(options);
  } catch (error) {
    expect(error).toBeInstanceOf(ColorEngineError);
    return (error as ColorEngineError).code;
  }
  throw new Error('expected normalizePaletteOptions to throw');
}

describe('normalizePaletteOptions invalid inputs', () => {
  const invalid: Array<{ label: string; options: unknown }> = [
    { label: 'undefined', options: undefined },
    { label: 'null', options: null },
    { label: 'array', options: [] },
    { label: 'string', options: '#fff' },
    { label: 'number', options: 42 },
    { label: 'date', options: new Date(0) },
    { label: 'missing primary', options: {} },
    { label: 'inherited primary', options: Object.create({ primary: '#fff' }) as object },
    { label: 'extra key', options: { primary: '#fff', extra: 1 } },
    { label: 'symbol key', options: { primary: '#fff', [Symbol('x')]: 1 } },
    { label: 'secondary number', options: { primary: '#fff', secondary: 5 } },
    { label: 'secondary array', options: { primary: '#fff', secondary: [] } },
    { label: 'secondary null', options: { primary: '#fff', secondary: null } },
    { label: 'secondary date', options: { primary: '#fff', secondary: new Date(0) } },
    { label: 'angle below min', options: { primary: '#fff', secondary: { angle: 14 } } },
    { label: 'angle above max', options: { primary: '#fff', secondary: { angle: 61 } } },
    { label: 'angle NaN', options: { primary: '#fff', secondary: { angle: Number.NaN } } },
    {
      label: 'angle infinite',
      options: { primary: '#fff', secondary: { angle: Number.POSITIVE_INFINITY } },
    },
    { label: 'angle string', options: { primary: '#fff', secondary: { angle: '30' } } },
    { label: 'direction invalid', options: { primary: '#fff', secondary: { direction: 'up' } } },
    { label: 'secondary extra key', options: { primary: '#fff', secondary: { foo: 1 } } },
    {
      label: 'throwing getter',
      options: {
        get primary(): string {
          throw new Error('getter boom');
        },
      },
    },
  ];

  for (const { label, options } of invalid) {
    it(`rejects ${label} with INVALID_OPTIONS`, () => {
      expect(invalidOptionsCode(options)).toBe('INVALID_OPTIONS');
    });
  }

  it('handles an input whose toString throws', () => {
    const hostile = {
      primary: '#fff',
      extra: 1,
      toString(): string {
        throw new Error('toString boom');
      },
    };
    let message = '';
    try {
      normalizePaletteOptions(hostile);
    } catch (error) {
      message = (error as ColorEngineError).message;
    }
    expect(message).toContain('<unprintable>');
  });

  it('never echoes more than 32 characters of input', () => {
    let message = '';
    try {
      normalizePaletteOptions('x'.repeat(200));
    } catch (error) {
      message = (error as ColorEngineError).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('x'.repeat(33));
  });
});

describe('normalizePaletteOptions valid inputs', () => {
  it('defaults angle to 30 and direction to cw', () => {
    expect(normalizePaletteOptions({ primary: '#fff' })).toEqual({
      primary: '#fff',
      angle: 30,
      direction: 'cw',
    });
  });

  it('accepts boundary angles 15 and 60', () => {
    expect(normalizePaletteOptions({ primary: '#fff', secondary: { angle: 15 } }).angle).toBe(15);
    expect(normalizePaletteOptions({ primary: '#fff', secondary: { angle: 60 } }).angle).toBe(60);
  });

  it('accepts ccw direction', () => {
    expect(
      normalizePaletteOptions({ primary: '#fff', secondary: { angle: 15, direction: 'ccw' } }),
    ).toEqual({ primary: '#fff', angle: 15, direction: 'ccw' });
  });

  it('returns the primary value untouched', () => {
    const primary = { not: 'a string' };
    expect(normalizePaletteOptions({ primary }).primary).toBe(primary);
  });

  it('accepts frozen options', () => {
    const options = Object.freeze({
      primary: '#fff',
      secondary: Object.freeze({ angle: 45, direction: 'ccw' as const }),
    });
    expect(normalizePaletteOptions(options)).toEqual({
      primary: '#fff',
      angle: 45,
      direction: 'ccw',
    });
  });

  it('accepts null-prototype options and secondary', () => {
    const secondary = Object.assign(Object.create(null) as object, { angle: 20 });
    const options = Object.assign(Object.create(null) as object, {
      primary: '#fff',
      secondary,
    });
    expect(normalizePaletteOptions(options)).toEqual({
      primary: '#fff',
      angle: 20,
      direction: 'cw',
    });
  });
});
