/** An opaque sRGB channel value in the inclusive range 0–255. */
export interface Rgb255 {
  r: number;
  g: number;
  b: number;
}

/** A successfully parsed hex color, retaining the caller's original input. */
export interface ParsedHex {
  input: string;
  /** Uppercase `#RRGGBB`. */
  normalized: string;
  rgb: Rgb255;
}

/** A discriminated result: either a value or an error, never both. */
export type Result<TValue, TError> = { ok: true; value: TValue } | { ok: false; error: TError };

/** Linear-light sRGB channels, nominally in the 0–1 range. */
export interface LinearRgb {
  r: number;
  g: number;
  b: number;
}

/** An OKLab color (D65). */
export interface OKLab {
  /** Perceived lightness. */
  l: number;
  /** Green-red opponent axis. */
  a: number;
  /** Blue-yellow opponent axis. */
  b: number;
}

/** A cylindrical OKLCH color derived from OKLab. */
export interface OKLCH {
  /** Perceived lightness. */
  l: number;
  /** Chroma. */
  c: number;
  /** Hue in degrees, normalized to [0, 360). */
  h: number;
}
