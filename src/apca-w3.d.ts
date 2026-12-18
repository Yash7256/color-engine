/**
 * Minimal local typings for `apca-w3` (APCA 0.1.9), which ships no types.
 * Signatures follow the package source: `APCAcontrast` takes the linear
 * luminances produced by `sRGBtoY` (text first — polarity matters).
 */
declare module 'apca-w3' {
  export function APCAcontrast(txtY: number, bgY: number, places?: number): number;
  export function sRGBtoY(rgb: readonly number[]): number;
}
