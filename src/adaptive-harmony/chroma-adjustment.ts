import { clamp } from '../core/color-math';
import { CHROMA_RATIO_CAP, CHROMA_WEIGHTS } from './constants';
import type { Shade } from './constants';

/**
 * Adjust chroma for a target shade relative to the primary's slot.
 *
 * Formula: primaryC * clamp(weight[shade] / weight[slot], 0, CHROMA_RATIO_CAP).
 * Achromatic primaries yield 0. Tinted grays scale continuously through the
 * weights. No gamut mapping is applied here.
 */
export function adjustChroma(
  primaryC: number,
  slot: Shade,
  shade: Shade,
  isAchromatic: boolean,
): number {
  if (isAchromatic) {
    return 0;
  }

  const safePrimaryC = Number.isFinite(primaryC) ? Math.max(0, primaryC) : 0;
  const slotWeight = CHROMA_WEIGHTS[slot];
  const shadeWeight = CHROMA_WEIGHTS[shade];
  const ratio = clamp(shadeWeight / slotWeight, 0, CHROMA_RATIO_CAP);
  // When safePrimaryC is 0 the product is 0, so the former explicit zero branch
  // was redundant (kept out to avoid an equivalent Stryker mutant).
  return safePrimaryC * ratio;
}
