import { APCAcontrast, sRGBtoY } from 'apca-w3';
import { parseColor, toOklab, toRgb, toRgb255 } from './convert.js';
import type { ColorInput, WcagLevel, WcagOptions } from './types.js';

/** Linearize one gamma-encoded sRGB channel (WCAG 2.x / IEC 61966-2-1). */
function linearize(channel: number): number {
  const c = Math.min(1, Math.max(0, channel));
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * WCAG 2.x relative luminance: `0.2126·R + 0.7152·G + 0.0722·B`
 * over linearized sRGB channels, in the 0–1 range.
 * Alpha is ignored — WCAG contrast assumes opaque colors; composite
 * translucent colors over their background first if needed.
 */
export function relativeLuminance(input: ColorInput): number {
  const { r, g, b } = toRgb(input);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG 2.x contrast ratio between two colors, in the range 1–21. Symmetric. */
export function wcagContrast(a: ColorInput, b: ColorInput): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

const WCAG_THRESHOLDS: Record<WcagLevel, { normal: number; large: number }> = {
  AA: { normal: 4.5, large: 3 },
  AAA: { normal: 7, large: 4.5 },
};

/** Whether a WCAG contrast ratio meets the requested level (default AA, normal text). */
export function meetsWcag(ratio: number, options: WcagOptions = {}): boolean {
  const level = options.level ?? 'AA';
  const threshold = options.largeText
    ? WCAG_THRESHOLDS[level].large
    : WCAG_THRESHOLDS[level].normal;
  return ratio >= threshold;
}

/** The highest WCAG level a ratio satisfies: `'AAA'`, `'AA'`, or `'fail'`. */
export function wcagLevelForRatio(
  ratio: number,
  options: Pick<WcagOptions, 'largeText'> = {},
): WcagLevel | 'fail' {
  if (meetsWcag(ratio, { ...options, level: 'AAA' })) return 'AAA';
  if (meetsWcag(ratio, { ...options, level: 'AA' })) return 'AA';
  return 'fail';
}

/** Blend a translucent foreground over an opaque background (gamma-encoded sRGB). */
function compositeOver(foreground: ColorInput, background: ColorInput) {
  const fg = toRgb255(foreground);
  if (fg.alpha >= 1) return [fg.r, fg.g, fg.b];
  const bg = toRgb255(background);
  const blend = (f: number, b: number) => Math.round(f * fg.alpha + b * (1 - fg.alpha));
  return [blend(fg.r, bg.r), blend(fg.g, bg.g), blend(fg.b, bg.b)];
}

/**
 * APCA (Advanced Perceptual Contrast Algorithm, 0.1.9) lightness contrast `Lc`.
 * Polarity-sensitive: text color first, background second. Positive values mean
 * dark text on a light background, negative values light text on dark.
 * Roughly, |Lc| 60 ≈ WCAG 4.5:1 and |Lc| 75+ suits fluent body text.
 * Translucent text is composited over the background before scoring.
 */
export function apcaContrast(text: ColorInput, background: ColorInput): number {
  const textRgb = compositeOver(text, background);
  const bg = toRgb255(background);
  return APCAcontrast(sRGBtoY(textRgb), sRGBtoY([bg.r, bg.g, bg.b]));
}

/**
 * Perceptual color difference: Euclidean distance in OKLab (ΔE OK).
 * 0 means identical; ~0.02 is around one just-noticeable difference.
 */
export function deltaEOk(a: ColorInput, b: ColorInput): number {
  const ca = toOklab(parseColor(a));
  const cb = toOklab(parseColor(b));
  return Math.hypot(ca.l - cb.l, ca.a - cb.a, ca.b - cb.b);
}

/** Alias for {@link deltaEOk}. */
export const oklabDistance = deltaEOk;
