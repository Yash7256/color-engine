import { interpolate } from 'culori';
import { parseColor, toHex } from './convert.js';
import type { ColorInput } from './types.js';

function assertUnitInterval(t: number): void {
  if (!Number.isFinite(t) || t < 0 || t > 1) {
    throw new RangeError(`Interpolation position must be between 0 and 1, got ${t}`);
  }
}

/**
 * Mix two colors in OKLCH at position `t` (0 = `a`, 1 = `b`), returned as hex.
 * Interpolating perceptually keeps midpoints from going muddy the way
 * naive sRGB mixing does.
 * @throws {RangeError} when `t` is outside 0–1.
 */
export function mixOklch(a: ColorInput, b: ColorInput, t = 0.5): string {
  assertUnitInterval(t);
  const mix = interpolate([parseColor(a), parseColor(b)], 'oklch');
  return toHex(mix(t));
}

/**
 * An evenly spaced OKLCH gradient between two colors, endpoints included,
 * returned as hex strings. `steps` must be an integer ≥ 2.
 * @throws {RangeError} when `steps` is invalid.
 */
export function paletteSteps(a: ColorInput, b: ColorInput, steps: number): string[] {
  if (!Number.isInteger(steps) || steps < 2) {
    throw new RangeError(`steps must be an integer >= 2, got ${steps}`);
  }
  return Array.from({ length: steps }, (_, i) => mixOklch(a, b, i / (steps - 1)));
}
