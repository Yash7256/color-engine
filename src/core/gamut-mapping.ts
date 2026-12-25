import { ACHROMATIC_EPSILON, degreesToRadians, GAMUT_EPSILON, normalizeHue } from './color-math';
import type { OKLCH } from './color-types';

export { GAMUT_EPSILON } from './color-math';

/** Search domain cap for chroma. sRGB never needs more than this. */
export const MAX_CHROMA_CAP = 0.5;

/** Probe distance used by maximality tests: c + 2*tolerance must exit the gamut. */
export const GAMUT_FIT_TOLERANCE = 1e-6;

/** Probe used to distinguish a boundary touch from a real exit. */
const EXIT_PROBE = 1e-12;
/** Small retreat that keeps a computed boundary root safely inside the epsilon band. */
const ROOT_BACKOFF = 1e-9;

const BOUNDS = [-GAMUT_EPSILON, 1 + GAMUT_EPSILON] as const;

interface Cubic {
  c3: number;
  c2: number;
  c1: number;
  c0: number;
}

// Mirrors OKLAB_TO_LMS and LMS_TO_LINEAR_SRGB in color-conversion.ts. At fixed
// L and h, each LMS prime is linear in C; cubing it makes every linear-RGB
// channel a cubic polynomial in C. Keeping the coefficients here lets the
// first-exit calculation be exact instead of assuming a convex gamut slice.
const OKLAB_TO_LMS_SLOPES = {
  l: [0.3963377774, 0.2158037573],
  m: [-0.1055613458, -0.0638541728],
  s: [-0.0894841775, -1.291485548],
} as const;

const LMS_TO_LINEAR_SRGB = {
  r: [4.0767416621, -3.3077115913, 0.2309699292],
  g: [-1.2684380046, 2.6097574011, -0.3413193965],
  b: [-0.0041960863, -0.7034186147, 1.707614701],
} as const;

function evaluate(cubic: Cubic, c: number): number {
  return ((cubic.c3 * c + cubic.c2) * c + cubic.c1) * c + cubic.c0;
}

function derivativeRoots(cubic: Cubic): number[] {
  const a = 3 * cubic.c3;
  const b = 2 * cubic.c2;
  const discriminant = b * b - 4 * a * cubic.c1;
  const sqrt = Math.sqrt(discriminant);

  // The third candidate covers a degenerate (quadratic or linear) derivative;
  // non-finite or out-of-domain values are discarded by the filter.
  return [(-b - sqrt) / (2 * a), (-b + sqrt) / (2 * a), -cubic.c1 / b]
    .filter((root) => Number.isFinite(root) && root > 0 && root < MAX_CHROMA_CAP)
    .sort((left, right) => left - right);
}

function bisectRoot(cubic: Cubic, low: number, high: number, lowNegative: boolean): number {
  for (let iteration = 0; iteration < 40; iteration += 1) {
    const middle = (low + high) / 2;
    if (evaluate(cubic, middle) < 0 === lowNegative) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function channelCubics(l: number, h: number): [Cubic, Cubic, Cubic] {
  const radians = degreesToRadians(normalizeHue(h));
  const cosHue = Math.cos(radians);
  const sinHue = Math.sin(radians);
  const slopes = [
    OKLAB_TO_LMS_SLOPES.l[0] * cosHue + OKLAB_TO_LMS_SLOPES.l[1] * sinHue,
    OKLAB_TO_LMS_SLOPES.m[0] * cosHue + OKLAB_TO_LMS_SLOPES.m[1] * sinHue,
    OKLAB_TO_LMS_SLOPES.s[0] * cosHue + OKLAB_TO_LMS_SLOPES.s[1] * sinHue,
  ];
  const lms = slopes.map((slope) => ({
    c3: slope * slope * slope,
    c2: 3 * l * slope * slope,
    c1: 3 * l * l * slope,
    c0: l * l * l,
  }));

  const rows = [LMS_TO_LINEAR_SRGB.r, LMS_TO_LINEAR_SRGB.g, LMS_TO_LINEAR_SRGB.b];
  const [light, medium, short] = lms as [Cubic, Cubic, Cubic];
  return rows.map((row) => ({
    c3: row[0] * light.c3 + row[1] * medium.c3 + row[2] * short.c3,
    c2: row[0] * light.c2 + row[1] * medium.c2 + row[2] * short.c2,
    c1: row[0] * light.c1 + row[1] * medium.c1 + row[2] * short.c1,
    c0: row[0] * light.c0 + row[1] * medium.c0 + row[2] * short.c0,
  })) as [Cubic, Cubic, Cubic];
}

/**
 * Largest C such that every chroma in [0, C] stays within the epsilon band.
 * sRGB slices are not always convex, so this returns the first exit instead
 * of the last point that happens to be in gamut.
 */
function firstExitChroma(l: number, h: number): number {
  const cubics = channelCubics(l, h);
  // Below ACHROMATIC_EPSILON the conversion snaps to gray, which is always
  // inside the band, so the first possible exit is that threshold itself.
  let candidate = Number.POSITIVE_INFINITY;

  for (const cubic of cubics) {
    for (const bound of BOUNDS) {
      const shifted: Cubic = { c3: cubic.c3, c2: cubic.c2, c1: cubic.c1, c0: cubic.c0 - bound };
      const points = [0, ...derivativeRoots(shifted), MAX_CHROMA_CAP];

      for (let index = 0; index < points.length - 1; index += 1) {
        const low = points[index] as number;
        const high = points[index + 1] as number;
        const lowNegative = evaluate(shifted, low) < 0;
        const highNegative = evaluate(shifted, high) < 0;

        if (lowNegative !== highNegative) {
          const root = bisectRoot(shifted, low, high, lowNegative);
          const after = Math.min(MAX_CHROMA_CAP, root + EXIT_PROBE);
          // Below the achromatic threshold the conversion snaps to gray, so
          // the first real exit is the threshold itself, not the cubic root.
          candidate = Math.min(candidate, after < ACHROMATIC_EPSILON ? ACHROMATIC_EPSILON : root);
        }
      }
    }
  }

  return Math.max(0, Math.min(MAX_CHROMA_CAP, candidate) - ROOT_BACKOFF);
}

/**
 * Largest chroma at fixed L and h for which every chroma in [0, C] is in gamut.
 * Returns 0 for non-finite inputs and at the lightness endpoints.
 */
export function maxChromaAt(l: number, h: number): number {
  if (!Number.isFinite(l) || !Number.isFinite(h)) return 0;
  if (l <= 0 || l >= 1) return 0;
  return firstExitChroma(l, h);
}

/**
 * True when the whole chroma ramp from 0 to C is representable in sRGB.
 * Uses the same epsilon band and first-exit definition as `maxChromaAt`.
 */
export function isInGamut(color: OKLCH): boolean {
  if (!Number.isFinite(color.l) || !Number.isFinite(color.c) || !Number.isFinite(color.h)) {
    return false;
  }
  if (color.c < 0) return false;
  return color.c <= maxChromaAt(color.l, color.h);
}

/**
 * Return a fresh color with unchanged L and h and the smallest chroma change
 * needed to enter sRGB gamut. C never increases and is monotone in the input C.
 */
export function fitChromaToGamut(color: OKLCH): OKLCH {
  const { l, c, h } = color;
  if (c < 0) return { l, c: 0, h };
  if (!Number.isFinite(c)) return { l, c: 0, h };

  return { l, c: Math.min(c, maxChromaAt(l, h)), h };
}
