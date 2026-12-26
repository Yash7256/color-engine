import { ALGORITHM_VERSION } from '../adaptive-harmony/constants';
import { generateAdaptiveHarmony } from '../adaptive-harmony/entry';
import { ColorEngineError } from '../adaptive-harmony/errors';
import type { Result } from '../core/color-types';
import { PALETTE_CONSTANTS } from './constants';
import { normalizePaletteOptions } from './options';
import { runPaletteChecks } from './palette-checks';
import { deriveSecondary } from './secondary';
import type { AdaptivePalette, PaletteIssue } from './types';

export type {
  AdaptivePalette,
  PaletteDirection,
  PaletteIssue,
  PaletteIssueCode,
  PaletteOptions,
  PaletteRole,
  SecondaryDerivation,
  SecondaryOptions,
} from './types';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function generatePaletteChecked(options: unknown): AdaptivePalette {
  const { primary, angle, direction } = normalizePaletteOptions(options);
  const primaryResult = generateAdaptiveHarmony({ primary });
  const derived = deriveSecondary(
    {
      hex: primaryResult.primary.normalized,
      l: primaryResult.primary.oklch.l,
      c: primaryResult.primary.oklch.c,
      h: primaryResult.primary.oklch.h,
      isAchromatic: primaryResult.primary.isAchromatic,
    },
    angle,
    direction,
  );
  const secondaryResult = derived.mirrored
    ? primaryResult
    : generateAdaptiveHarmony({ primary: derived.hex });
  const warnings = runPaletteChecks({
    mirrored: derived.mirrored,
    intendedHue: derived.intended?.h ?? primaryResult.primary.oklch.h,
    intendedChroma: derived.intended?.c ?? secondaryResult.primary.oklch.c,
    primaryOklch: primaryResult.primary.oklch,
    secondaryOklch: secondaryResult.primary.oklch,
  });
  const derivation = Object.freeze({
    harmony: 'analogous' as const,
    angle,
    direction,
    sourceHue: roundTo(primaryResult.primary.oklch.h, 4),
    intendedHue: derived.intended ? roundTo(derived.intended.h, 4) : null,
    relativeSaturation: roundTo(derived.relativeSaturation, 6),
    mirrored: derived.mirrored,
  });
  const secondaryRole = Object.freeze({ ...secondaryResult, derivation });
  const frozenWarnings = Object.freeze(
    warnings.map((warning) => Object.freeze({ ...warning })),
  ) as PaletteIssue[];
  return Object.freeze({
    mode: 'adaptive-palette' as const,
    roles: Object.freeze({ primary: primaryResult, secondary: secondaryRole }),
    metadata: Object.freeze({
      paletteVersion: PALETTE_CONSTANTS.PALETTE_VERSION,
      algorithmVersion: ALGORITHM_VERSION,
      warnings: frozenWarnings,
    }),
  });
}

/**
 * Generate an adaptive palette: the primary scale plus a secondary scale
 * derived by rotating the primary hue by the analogous angle.
 *
 * @example
 * ```ts
 * import { generateAdaptivePalette } from 'adaptive-harmony';
 *
 * const palette = generateAdaptivePalette({ primary: '#6750A4' });
 * console.log(palette.roles.secondary.derivation.intendedHue);
 * ```
 */
export function generateAdaptivePalette(options: unknown): AdaptivePalette {
  try {
    return generatePaletteChecked(options);
  } catch (error) {
    if (error instanceof ColorEngineError) {
      throw error;
    }
    throw new ColorEngineError(
      'INTERNAL_ERROR',
      'Unexpected failure while generating the adaptive palette.',
      { cause: error },
    );
  }
}

/**
 * Non-throwing variant of `generateAdaptivePalette`.
 *
 * @example
 * ```ts
 * import { tryGenerateAdaptivePalette } from 'adaptive-harmony';
 *
 * const outcome = tryGenerateAdaptivePalette({ primary: '#6750A4' });
 * if (outcome.ok) {
 *   console.log(outcome.value.mode);
 * } else {
 *   console.error(outcome.error.code);
 * }
 * ```
 */
export function tryGenerateAdaptivePalette(
  options: unknown,
): Result<AdaptivePalette, ColorEngineError> {
  try {
    return { ok: true, value: generatePaletteChecked(options) };
  } catch (error) {
    if (error instanceof ColorEngineError) {
      return { ok: false, error };
    }
    return {
      ok: false,
      error: new ColorEngineError(
        'INTERNAL_ERROR',
        'Unexpected failure while generating the adaptive palette.',
        { cause: error },
      ),
    };
  }
}
