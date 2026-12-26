import { oklabDistance } from '../core/color-math';
import { hueDifference } from '../core/hue';
import { PALETTE_CONSTANTS } from './constants';
import type { PaletteIssue } from './types';

export interface PaletteChecksInput {
  mirrored: boolean;
  intendedHue: number;
  intendedChroma: number;
  primaryOklch: { l: number; c: number; h: number };
  secondaryOklch: { l: number; c: number; h: number };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function runPaletteChecks(input: PaletteChecksInput): PaletteIssue[] {
  if (input.mirrored) {
    return [
      {
        code: 'PRIMARY_ACHROMATIC',
        role: null,
        message: 'Primary has no usable hue, so the secondary mirrors it.',
      },
    ];
  }

  const issues: PaletteIssue[] = [];

  const distance = oklabDistance(input.primaryOklch, input.secondaryOklch);
  if (distance < PALETTE_CONSTANTS.MIN_ROLE_DISTANCE) {
    const value = roundTo(distance, 4);
    const limit = PALETTE_CONSTANTS.MIN_ROLE_DISTANCE;
    issues.push({
      code: 'ROLES_TOO_CLOSE',
      role: 'secondary',
      message: `Secondary base is only ${value} from the primary (minimum ${limit}).`,
      value,
      limit,
    });
  }

  const drift = Math.abs(hueDifference(input.intendedHue, input.secondaryOklch.h));
  const tolerance = Math.max(
    PALETTE_CONSTANTS.HUE_TOLERANCE_MIN_DEG,
    PALETTE_CONSTANTS.HUE_TOLERANCE_CHROMA_K / Math.max(input.secondaryOklch.c, 0.000001),
  );
  if (drift > tolerance) {
    const value = roundTo(drift, 1);
    const limit = roundTo(tolerance, 1);
    issues.push({
      code: 'SECONDARY_HUE_DRIFT',
      role: 'secondary',
      message: `Secondary hue differs from the intended hue by ${value} degrees after rounding to HEX (limit ${limit}).`,
      value,
      limit,
    });
  }

  const ratio = input.secondaryOklch.c / input.intendedChroma;
  if (ratio < PALETTE_CONSTANTS.MAX_CLIP_RATIO) {
    const value = roundTo(ratio, 2);
    const limit = PALETTE_CONSTANTS.MAX_CLIP_RATIO;
    issues.push({
      code: 'SECONDARY_CLIPPED',
      role: 'secondary',
      message: `Secondary chroma was reduced to ${value} of its target to fit the sRGB gamut.`,
      value,
      limit,
    });
  }

  return issues;
}
