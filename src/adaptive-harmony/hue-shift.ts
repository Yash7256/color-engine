import { normalizeHue } from '../core/color-math';
import {
  ANCHOR_LIGHTNESS,
  YELLOW_HUE_CENTER,
  YELLOW_HUE_HALF_WIDTH,
  YELLOW_HUE_MAX_SHIFT,
  YELLOW_SHIFT_L_HI,
  YELLOW_SHIFT_L_LO,
} from './constants';
import type { Shade } from './constants';

function smooth(x: number, lo: number, hi: number): number {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * Hue for a derived shade. Only shades DARKER than the primary move, and only
 * for hues near yellow: they rotate toward orange so they do not look olive.
 */
export function shadeHue(primaryH: number, primaryL: number, shade: Shade): number {
  const shadeL = ANCHOR_LIGHTNESS[shade];
  const distance = Math.abs(normalizeHue(primaryH) - YELLOW_HUE_CENTER);
  const window = 1 - smooth(distance, 0, YELLOW_HUE_HALF_WIDTH);
  if (window === 0 || shadeL >= primaryL) return primaryH;
  const drop =
    smooth(primaryL, YELLOW_SHIFT_L_LO, YELLOW_SHIFT_L_HI) -
    smooth(shadeL, YELLOW_SHIFT_L_LO, YELLOW_SHIFT_L_HI);
  return normalizeHue(primaryH - YELLOW_HUE_MAX_SHIFT * window * drop);
}
