import { converter, formatCss, formatHex, formatHex8, parse } from 'culori';
import type { Color, Oklab, Oklch, Rgb } from 'culori';
import type { ColorInput, Rgb255 } from './types.js';

const toOklchColor = converter('oklch');
const toOklabColor = converter('oklab');
const toRgbColor = converter('rgb');

/** Parse a color without throwing. Returns `undefined` for unparseable strings. */
export function tryParseColor(input: ColorInput): Color | undefined {
  if (typeof input === 'string') {
    return parse(input);
  }
  return input;
}

/**
 * Parse a `ColorInput` into a culori color object.
 * @throws {TypeError} when a string is not a recognized CSS color.
 */
export function parseColor(input: ColorInput): Color {
  const color = tryParseColor(input);
  if (color === undefined) {
    throw new TypeError(`Unable to parse color: ${JSON.stringify(input)}`);
  }
  return color;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Convert any color to OKLCH (the perceptual space used for authoring). */
export function toOklch(input: ColorInput): Oklch {
  return toOklchColor(parseColor(input));
}

/** Convert any color to OKLab (the space behind OKLCH and ΔE OK). */
export function toOklab(input: ColorInput): Oklab {
  return toOklabColor(parseColor(input));
}

/** Convert any color to gamma-encoded sRGB, channels in the 0–1 range. */
export function toRgb(input: ColorInput): Rgb {
  return toRgbColor(parseColor(input));
}

/** Convert any color to sRGB channels in the 0–255 range (clamped, rounded). */
export function toRgb255(input: ColorInput): Rgb255 {
  const { r, g, b, alpha } = toRgb(input);
  return {
    r: Math.round(clamp01(r) * 255),
    g: Math.round(clamp01(g) * 255),
    b: Math.round(clamp01(b) * 255),
    alpha: alpha ?? 1,
  };
}

/**
 * Serialize as a hex string: `#rrggbb`, or `#rrggbbaa` when alpha < 1.
 * Wide-gamut colors (e.g. Display P3) are gamut-mapped into sRGB by culori.
 */
export function toHex(input: ColorInput): string {
  const color = parseColor(input);
  const alpha = color.alpha ?? 1;
  return alpha < 1 ? formatHex8(color) : formatHex(color);
}

function round(value: number, precision: number): string {
  return String(Number(value.toFixed(precision)));
}

/**
 * Format as a CSS `oklch()` string, e.g. `oklch(0.628 0.2577 29.2339)`,
 * or `oklch(0.628 0.2577 29.2339 / 0.5)` when alpha < 1.
 */
export function formatOklch(input: ColorInput, precision = 4): string {
  const { l, c, h, alpha } = toOklch(input);
  const base = `oklch(${round(l, precision)} ${round(c, precision)} ${round(h ?? 0, precision)}`;
  return alpha !== undefined && alpha < 1 ? `${base} / ${round(alpha, precision)})` : `${base})`;
}

/** Format a color as the CSS serialization of its original color space. */
export function toCssString(input: ColorInput): string {
  return formatCss(parseColor(input));
}
