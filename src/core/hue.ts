import { normalizeHue } from './color-math';

function requireFiniteHue(value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError('Hue must be a finite number.');
  }
}

/** Rotate a hue by `delta` degrees, normalized to [0, 360). */
export function rotateHue(hue: number, delta: number): number {
  requireFiniteHue(hue);
  requireFiniteHue(delta);
  return normalizeHue(hue + delta);
}

/**
 * Signed shortest angle from `from` to `to`, in (-180, 180].
 * A tie of exactly 180 degrees returns +180.
 */
export function hueDifference(from: number, to: number): number {
  requireFiniteHue(from);
  requireFiniteHue(to);
  const diff = normalizeHue(to) - normalizeHue(from);
  if (diff <= -180) {
    return diff + 360;
  }
  if (diff > 180) {
    return diff - 360;
  }
  return diff;
}
