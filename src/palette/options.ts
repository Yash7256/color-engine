import { ColorEngineError } from '../adaptive-harmony/errors';
import { PALETTE_CONSTANTS } from './constants';
import type { PaletteDirection } from './types';

/** Bounded, sanitized excerpt of arbitrary caller input for error messages. */
function previewOf(value: unknown): string {
  let text: string;
  try {
    text = String(value);
  } catch {
    return '<unprintable>';
  }
  return text
    .replace(/[\s\p{Cc}]/gu, ' ')
    .trim()
    .slice(0, 32);
}

function invalidOptions(options: unknown, reason: string): ColorEngineError {
  return new ColorEngineError('INVALID_OPTIONS', `${reason} (got: ${previewOf(options)}).`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}

export function normalizePaletteOptions(options: unknown): {
  primary: unknown;
  angle: number;
  direction: PaletteDirection;
} {
  try {
    if (!isPlainObject(options)) {
      throw invalidOptions(
        options,
        'Options must be a plain object with a "primary" key and an optional "secondary" key',
      );
    }
    const keys = Reflect.ownKeys(options);
    if (!keys.includes('primary') || keys.some((key) => key !== 'primary' && key !== 'secondary')) {
      throw invalidOptions(
        options,
        'Options must include a "primary" key and may include only a "secondary" key',
      );
    }
    const record = options as Record<string, unknown>;
    const primary = record['primary'];

    let angle: number = PALETTE_CONSTANTS.ANALOGOUS_ANGLE_DEFAULT;
    let direction: PaletteDirection = PALETTE_CONSTANTS.DEFAULT_DIRECTION as PaletteDirection;

    if (keys.includes('secondary')) {
      const secondary = record['secondary'];
      if (!isPlainObject(secondary)) {
        throw invalidOptions(options, '"secondary" must be a plain object');
      }
      const secondaryRecord = secondary as Record<string, unknown>;
      const secondaryKeys = Reflect.ownKeys(secondary);
      if (secondaryKeys.some((key) => key !== 'angle' && key !== 'direction')) {
        throw invalidOptions(options, '"secondary" may only include "angle" and "direction" keys');
      }
      if (secondaryKeys.includes('angle')) {
        const rawAngle = secondaryRecord['angle'];
        if (
          typeof rawAngle !== 'number' ||
          !Number.isFinite(rawAngle) ||
          rawAngle < PALETTE_CONSTANTS.ANALOGOUS_ANGLE_MIN ||
          rawAngle > PALETTE_CONSTANTS.ANALOGOUS_ANGLE_MAX
        ) {
          throw invalidOptions(
            options,
            `"angle" must be a finite number from ${PALETTE_CONSTANTS.ANALOGOUS_ANGLE_MIN} to ${PALETTE_CONSTANTS.ANALOGOUS_ANGLE_MAX}`,
          );
        }
        angle = rawAngle;
      }
      if (secondaryKeys.includes('direction')) {
        const rawDirection = secondaryRecord['direction'];
        if (rawDirection !== 'cw' && rawDirection !== 'ccw') {
          throw invalidOptions(options, '"direction" must be "cw" or "ccw"');
        }
        direction = rawDirection;
      }
    }

    return { primary, angle, direction };
  } catch (error) {
    if (error instanceof ColorEngineError) {
      throw error;
    }
    throw invalidOptions(options, 'Options could not be inspected safely');
  }
}
