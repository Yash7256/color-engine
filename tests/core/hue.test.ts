import { describe, expect, it } from 'vitest';
import { hueDifference, rotateHue } from '../../src/core/hue';

describe('rotateHue', () => {
  it.each([
    [350, 30, 20],
    [10, -30, 340],
    [0, 0, 0],
    [359.5, 0.5, 0],
    [10, -370, 0],
    [730, 0, 10],
  ])('rotateHue(%s, %s) = %s', (hue, delta, expected) => {
    expect(rotateHue(hue, delta)).toBe(expected);
  });

  it.each([
    [Number.NaN, 10],
    [10, Number.POSITIVE_INFINITY],
    [10, Number.NEGATIVE_INFINITY],
  ])('rotateHue(%s, %s) throws RangeError', (hue, delta) => {
    expect(() => rotateHue(hue, delta)).toThrowError(RangeError);
    expect(() => rotateHue(hue, delta)).toThrowError('Hue must be a finite number.');
  });
});

describe('hueDifference', () => {
  it.each([
    [350, 10, 20],
    [10, 350, -20],
    [0, 180, 180],
    [180, 0, 180],
    [90, 90, 0],
    [0, 181, -179],
  ])('hueDifference(%s, %s) = %s', (from, to, expected) => {
    expect(hueDifference(from, to)).toBe(expected);
  });

  it.each([
    [Number.NaN, 0],
    [0, Number.NaN],
    [Number.POSITIVE_INFINITY, 0],
    [0, Number.NEGATIVE_INFINITY],
  ])('hueDifference(%s, %s) throws RangeError', (from, to) => {
    expect(() => hueDifference(from, to)).toThrowError(RangeError);
    expect(() => hueDifference(from, to)).toThrowError('Hue must be a finite number.');
  });
});
