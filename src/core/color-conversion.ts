import { COLOR_ERROR_MESSAGES } from './color-errors';
import type { ColorError } from './color-errors';
import {
  clamp,
  degreesToRadians,
  GAMUT_EPSILON,
  isAchromatic,
  normalizeHue,
  radiansToDegrees,
} from './color-math';
import { parseHex } from './color-parser';
import type { LinearRgb, OKLab, OKLCH, Result, Rgb255 } from './color-types';

/**
 * Only `hexToOklch` and `oklchToHex` are domain-safe public conversions.
 * The low-level primitives below (`srgbToLinear`, `linearToSrgb`, the OKLab/OKLCH
 * matrix steps and `linearRgbToRgb255`) assume in-domain input; they are not
 * exported from `src/index.ts` and do not validate non-finite or out-of-range
 * values. Callers that need validation must use the two public conversions.
 */

// Bjorn Ottosson, "A perceptual color space for image processing" (2020).
// https://bottosson.github.io/posts/oklab/
const LINEAR_SRGB_TO_LMS = {
  l: [0.4122214708, 0.5363325363, 0.0514459929],
  m: [0.2119034982, 0.6806995451, 0.1073969566],
  s: [0.0883024619, 0.2817188376, 0.6299787005],
} as const;

const LMS_TO_OKLAB = {
  l: [0.2104542553, 0.793617785, -0.0040720468],
  a: [1.9779984951, -2.428592205, 0.4505937099],
  b: [0.0259040371, 0.7827717662, -0.808675766],
} as const;

const OKLAB_TO_LMS = {
  l: [1, 0.3963377774, 0.2158037573],
  m: [1, -0.1055613458, -0.0638541728],
  s: [1, -0.0894841775, -1.291485548],
} as const;

const LMS_TO_LINEAR_SRGB = {
  r: [4.0767416621, -3.3077115913, 0.2309699292],
  g: [-1.2684380046, 2.6097574011, -0.3413193965],
  b: [-0.0041960863, -0.7034186147, 1.707614701],
} as const;

const SRGB_MAX = 255;
const FLOAT_NOISE_EPSILON = 1e-12;

function srgbChannelToLinear(channel: number): number {
  const normalized = channel / SRGB_MAX;
  if (normalized <= 0.04045) {
    return normalized / 12.92;
  }
  return ((normalized + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(channel: number): number {
  // Stryker disable next-line EqualityOperator: at channel === 0 both branches return 0, so `<` and `<=` are equivalent.
  const isNegative = channel < 0;
  const safe = isNegative && channel >= -FLOAT_NOISE_EPSILON ? 0 : channel;
  if (safe <= 0.0031308) {
    return 12.92 * safe;
  }
  return 1.055 * safe ** (1 / 2.4) - 0.055;
}

/** Internal validation helper; exported for unit tests, not from `src/index.ts`. */
export function clampToSrgbChannel(channel: number, label: string): number {
  if (channel < -GAMUT_EPSILON || channel > 1 + GAMUT_EPSILON) {
    throw new RangeError(
      `oklchToHex: color is outside sRGB gamut (linear ${label} channel ${channel}).`,
    );
  }
  // Stryker disable next-line EqualityOperator: at 0 and 1 both comparison variants return the same clamped value.
  return channel < 0 ? 0 : channel > 1 ? 1 : channel;
}

function requireFinite(name: 'l' | 'c' | 'h', value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`oklchToHex: ${name} must be finite, received ${value}.`);
  }
}

function toHexByte(channel: number): string {
  const byte = Math.round(channel * SRGB_MAX);
  return byte.toString(16).toUpperCase().padStart(2, '0');
}

export function srgbToLinear(rgb: Rgb255): LinearRgb {
  return {
    r: srgbChannelToLinear(rgb.r),
    g: srgbChannelToLinear(rgb.g),
    b: srgbChannelToLinear(rgb.b),
  };
}

export function linearToSrgb(rgb: LinearRgb): { r: number; g: number; b: number } {
  return {
    r: linearChannelToSrgb(rgb.r),
    g: linearChannelToSrgb(rgb.g),
    b: linearChannelToSrgb(rgb.b),
  };
}

export function linearRgbToOklab(rgb: LinearRgb): OKLab {
  const l =
    LINEAR_SRGB_TO_LMS.l[0] * rgb.r +
    LINEAR_SRGB_TO_LMS.l[1] * rgb.g +
    LINEAR_SRGB_TO_LMS.l[2] * rgb.b;
  const m =
    LINEAR_SRGB_TO_LMS.m[0] * rgb.r +
    LINEAR_SRGB_TO_LMS.m[1] * rgb.g +
    LINEAR_SRGB_TO_LMS.m[2] * rgb.b;
  const s =
    LINEAR_SRGB_TO_LMS.s[0] * rgb.r +
    LINEAR_SRGB_TO_LMS.s[1] * rgb.g +
    LINEAR_SRGB_TO_LMS.s[2] * rgb.b;

  const lPrime = Math.cbrt(l);
  const mPrime = Math.cbrt(m);
  const sPrime = Math.cbrt(s);

  return {
    l: LMS_TO_OKLAB.l[0] * lPrime + LMS_TO_OKLAB.l[1] * mPrime + LMS_TO_OKLAB.l[2] * sPrime,
    a: LMS_TO_OKLAB.a[0] * lPrime + LMS_TO_OKLAB.a[1] * mPrime + LMS_TO_OKLAB.a[2] * sPrime,
    b: LMS_TO_OKLAB.b[0] * lPrime + LMS_TO_OKLAB.b[1] * mPrime + LMS_TO_OKLAB.b[2] * sPrime,
  };
}

export function oklabToLinearRgb(lab: OKLab): LinearRgb {
  const lPrime = OKLAB_TO_LMS.l[0] * lab.l + OKLAB_TO_LMS.l[1] * lab.a + OKLAB_TO_LMS.l[2] * lab.b;
  const mPrime = OKLAB_TO_LMS.m[0] * lab.l + OKLAB_TO_LMS.m[1] * lab.a + OKLAB_TO_LMS.m[2] * lab.b;
  const sPrime = OKLAB_TO_LMS.s[0] * lab.l + OKLAB_TO_LMS.s[1] * lab.a + OKLAB_TO_LMS.s[2] * lab.b;

  const l = lPrime * lPrime * lPrime;
  const m = mPrime * mPrime * mPrime;
  const s = sPrime * sPrime * sPrime;

  return {
    r: LMS_TO_LINEAR_SRGB.r[0] * l + LMS_TO_LINEAR_SRGB.r[1] * m + LMS_TO_LINEAR_SRGB.r[2] * s,
    g: LMS_TO_LINEAR_SRGB.g[0] * l + LMS_TO_LINEAR_SRGB.g[1] * m + LMS_TO_LINEAR_SRGB.g[2] * s,
    b: LMS_TO_LINEAR_SRGB.b[0] * l + LMS_TO_LINEAR_SRGB.b[1] * m + LMS_TO_LINEAR_SRGB.b[2] * s,
  };
}

export function oklabToOklch(lab: OKLab): OKLCH {
  const c = Math.hypot(lab.a, lab.b);
  if (isAchromatic(c)) {
    return { l: lab.l, c, h: 0 };
  }

  return {
    l: lab.l,
    c,
    h: normalizeHue(radiansToDegrees(Math.atan2(lab.b, lab.a))),
  };
}

export function oklchToOklab(lch: OKLCH): OKLab {
  if (isAchromatic(lch.c)) {
    return { l: lch.l, a: 0, b: 0 };
  }

  const hueRadians = degreesToRadians(normalizeHue(lch.h));
  return {
    l: lch.l,
    a: lch.c * Math.cos(hueRadians),
    b: lch.c * Math.sin(hueRadians),
  };
}

export function hexToOklch(hex: string): Result<OKLCH, ColorError> {
  const parsed = parseHex(hex);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, value: oklabToOklch(linearRgbToOklab(srgbToLinear(parsed.value.rgb))) };
}

/**
 * Convert a domain-valid OKLCH color to uppercase `#RRGGBB`.
 *
 * Non-finite components, negative chroma, lightness outside [0, 1] and colors
 * outside sRGB throw `RangeError`. A finite hue is normalized into [0, 360);
 * only float noise within `GAMUT_EPSILON` is clamped. Every returned string
 * matches `/^#[0-9A-F]{6}$/`.
 */
export function oklchToHex(color: OKLCH): string {
  requireFinite('l', color.l);
  requireFinite('c', color.c);
  requireFinite('h', color.h);

  if (color.c < 0) {
    throw new RangeError(`oklchToHex: c must be >= 0, received ${color.c}.`);
  }
  if (color.l < -GAMUT_EPSILON || color.l > 1 + GAMUT_EPSILON) {
    throw new RangeError(
      `oklchToHex: l must be within [0, 1] (+/- ${GAMUT_EPSILON}), received ${color.l}.`,
    );
  }

  // `oklchToOklab` normalizes a finite hue into [0, 360) itself, so the common
  // path needs no extra object or normalizeHue call here.
  // Stryker disable next-line ConditionalExpression, EqualityOperator: the fast path and its copy differ only when l is already clamped; validation above makes every mutant equivalent.
  const lch = color.l >= 0 && color.l <= 1 ? color : { ...color, l: clamp(color.l, 0, 1) };
  const linear = oklabToLinearRgb(oklchToOklab(lch));
  // `linear` is freshly allocated by oklabToLinearRgb; clamp it in place to
  // avoid a second per-call intermediate on this hot path.
  linear.r = clampToSrgbChannel(linear.r, 'r');
  linear.g = clampToSrgbChannel(linear.g, 'g');
  linear.b = clampToSrgbChannel(linear.b, 'b');
  const srgb = linearToSrgb(linear);
  return `#${toHexByte(srgb.r)}${toHexByte(srgb.g)}${toHexByte(srgb.b)}`;
}

export function isLinearRgbInGamut(rgb: LinearRgb): boolean {
  return [rgb.r, rgb.g, rgb.b].every(
    (channel) => channel >= -FLOAT_NOISE_EPSILON && channel <= 1 + FLOAT_NOISE_EPSILON,
  );
}

export function linearRgbToRgb255(rgb: LinearRgb): Rgb255 {
  return {
    r: Math.round(linearChannelToSrgb(rgb.r) * SRGB_MAX),
    g: Math.round(linearChannelToSrgb(rgb.g) * SRGB_MAX),
    b: Math.round(linearChannelToSrgb(rgb.b) * SRGB_MAX),
  };
}

// Keep the message map referenced in-module for stable error behavior.
void COLOR_ERROR_MESSAGES;
