import type { Color } from 'culori';

export type { Color, Oklab, Oklch, Rgb } from 'culori';

/**
 * Anything the engine accepts as a color: a CSS Color 4 string
 * (hex, `rgb()`, `hsl()`, `oklch()`, `color(display-p3 …)`, named colors, …)
 * or a culori color object.
 */
export type ColorInput = string | Color;

/** sRGB channels in the 0–255 range. `alpha` is 0–1 and defaults to 1. */
export interface Rgb255 {
  r: number;
  g: number;
  b: number;
  alpha: number;
}

export type WcagLevel = 'AA' | 'AAA';

export interface WcagOptions {
  level?: WcagLevel;
  /** Large text: ≥ 18pt (24px), or ≥ 14pt (19px) bold — WCAG 2.x definition. */
  largeText?: boolean;
}
