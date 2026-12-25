import type { ColorErrorCode } from '../core/color-errors';
import type { Shade } from './constants';
import type { ScaleIssue } from './validate-scale';

/** Error codes surfaced by `generateAdaptiveHarmony` and `tryGenerateAdaptiveHarmony`. */
export type ColorEngineErrorCode =
  /** Options are not a plain object with exactly one `primary` key. */
  | 'INVALID_OPTIONS'
  /** `options.primary` failed strict hex parsing; see `parseCode`. */
  | 'INVALID_PRIMARY'
  /** A generated scale failed validation; see `issues`. */
  | 'SCALE_VALIDATION_FAILED'
  /** An unexpected exception occurred; see `cause`. */
  | 'INTERNAL_ERROR';

export interface ColorEngineErrorOptions {
  readonly issues?: readonly ScaleIssue[];
  readonly parseCode?: ColorErrorCode;
  readonly cause?: unknown;
}

/**
 * Error thrown by `generateAdaptiveHarmony` and returned by
 * `tryGenerateAdaptiveHarmony`.
 *
 * Carries a machine-readable `code`, plus `issues` for validation failures,
 * `parseCode` for hex parse failures, and `cause` for unexpected exceptions.
 * Messages never echo more than 32 characters of caller input.
 *
 * @example
 * ```ts
 * import { generateAdaptiveHarmony, ColorEngineError } from 'designers-room-engine';
 *
 * try {
 *   generateAdaptiveHarmony({ primary: '6750A4' });
 * } catch (error) {
 *   if (error instanceof ColorEngineError) {
 *     console.log(error.code, error.parseCode); // INVALID_PRIMARY MISSING_HASH
 *   }
 * }
 * ```
 */
export class ColorEngineError extends Error {
  readonly code: ColorEngineErrorCode;
  declare readonly issues?: readonly ScaleIssue[];
  declare readonly parseCode?: ColorErrorCode;
  declare readonly cause?: unknown;

  constructor(code: ColorEngineErrorCode, message: string, options: ColorEngineErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ColorEngineError';
    this.code = code;
    if (options.issues !== undefined) {
      this.issues = Object.freeze(
        options.issues.map((issue) => {
          const copy: ScaleIssue = { ...issue };
          if (copy.shades !== undefined) {
            copy.shades = Object.freeze([...copy.shades]) as [Shade, Shade];
          }
          return Object.freeze(copy);
        }),
      ) as readonly ScaleIssue[];
    }
    if (options.parseCode !== undefined) {
      this.parseCode = options.parseCode;
    }
  }
}
