import { DARKEST_SHADE, POSITION_EPSILON, POSITION_THRESHOLDS } from './constants';
import type { Shade } from './constants';

/**
 * Map an OKLCH lightness to a shade index.
 *
 * Boundaries are the exact table values and are inclusive within
 * POSITION_EPSILON (1e-9). The lightest slot whose threshold satisfies
 * `l + POSITION_EPSILON >= threshold` wins. Values above 1 map to shade 50;
 * values below 0 map to shade 950.
 */
export function getShadePosition(l: number): Shade {
  if (!Number.isFinite(l)) {
    throw new RangeError('Lightness must be a finite number.');
  }

  for (const threshold of POSITION_THRESHOLDS) {
    if (l + POSITION_EPSILON >= threshold.min) {
      return threshold.shade;
    }
  }

  return DARKEST_SHADE;
}
