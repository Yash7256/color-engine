import { oklchToHex } from '../core/color-conversion';
import { maxChromaAt } from '../core/gamut-mapping';
import { rotateHue } from '../core/hue';
import { PALETTE_CONSTANTS } from './constants';
import type { PaletteDirection } from './types';

export function deriveSecondary(
  primary: { hex: string; l: number; c: number; h: number; isAchromatic: boolean },
  angle: number,
  direction: PaletteDirection,
): {
  mirrored: boolean;
  hex: string;
  relativeSaturation: number;
  intended: { l: number; c: number; h: number } | null;
} {
  const lRef = Math.min(
    PALETTE_CONSTANTS.REF_LIGHTNESS_MAX,
    Math.max(PALETTE_CONSTANTS.REF_LIGHTNESS_MIN, primary.l),
  );
  const sP = primary.isAchromatic ? 0 : Math.min(1, primary.c / maxChromaAt(lRef, primary.h));
  if (primary.isAchromatic || sP < PALETTE_CONSTANTS.ACHROMATIC_REL_SAT) {
    return { mirrored: true, hex: primary.hex, relativeSaturation: sP, intended: null };
  }
  const hS = rotateHue(primary.h, direction === 'cw' ? angle : -angle);
  const lS = Math.min(
    PALETTE_CONSTANTS.SECONDARY_LIGHTNESS_MAX,
    Math.max(PALETTE_CONSTANTS.SECONDARY_LIGHTNESS_MIN, primary.l),
  );
  const sS = Math.min(
    PALETTE_CONSTANTS.SAT_MAX,
    Math.max(PALETTE_CONSTANTS.SAT_MIN, PALETTE_CONSTANTS.SECONDARY_SAT_FACTOR * sP),
  );
  const cS = sS * maxChromaAt(lS, hS);
  const hex = oklchToHex({ l: lS, c: cS, h: hS });
  return { mirrored: false, hex, relativeSaturation: sP, intended: { l: lS, c: cS, h: hS } };
}
