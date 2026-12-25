import type { OKLab, OKLCH } from './color-types';

/**
 * Chroma below this value is treated as achromatic.
 *
 * Measured over all 16,777,216 eight-bit sRGB colors: the maximum chroma of an
 * exact gray (#000000..#FFFFFF) is 3.7e-8 and the minimum chroma of a non-gray
 * color is 1.06e-3. ACHROMATIC_EPSILON = 1e-6 sits inside that empty gap, so it
 * separates the two populations without discarding any real tint.
 */
export const ACHROMATIC_EPSILON = 1e-6;

/** Float-noise allowance shared by gamut fitting and scale validation. */
export const GAMUT_EPSILON = 1e-6;

/** True when a chroma value is indistinguishable from zero at eight-bit precision. */
export function isAchromatic(c: number): boolean {
  return c < ACHROMATIC_EPSILON;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function radiansToDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/** Normalize a hue to [0, 360). Non-finite values map to 0. */
export function normalizeHue(degrees: number): number {
  if (!Number.isFinite(degrees)) {
    return 0;
  }

  const normalized = degrees % 360;
  if (normalized === 0) {
    return 0;
  }
  // Stryker disable next-line EqualityOperator: zero was returned above, so `<` and `<=` are equivalent for every remaining value.
  return normalized < 0 ? normalized + 360 : normalized;
}

function toOklab(color: OKLab | OKLCH): OKLab {
  if ('c' in color) {
    const hueRadians = degreesToRadians(normalizeHue(color.h));
    return {
      l: color.l,
      a: color.c * Math.cos(hueRadians),
      b: color.c * Math.sin(hueRadians),
    };
  }
  return color;
}

/** Euclidean distance in OKLab. Accepts OKLab or OKLCH (OKLCH is converted via c/h). */
export function oklabDistance(a: OKLab | OKLCH, b: OKLab | OKLCH): number {
  const la = toOklab(a);
  const lb = toOklab(b);
  return Math.hypot(la.l - lb.l, la.a - lb.a, la.b - lb.b);
}
