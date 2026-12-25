import { parseHex } from '../core/color-parser';
import type { ParsedHex, Result } from '../core/color-types';
import type { PrimaryAnalysis } from './analyze-primary';
import { analyzePrimary } from './analyze-primary';
import { ALGORITHM_VERSION, SHADES } from './constants';
import type { Shade } from './constants';
import { ColorEngineError } from './errors';
import type { ShadeScale } from './shade-generation';
import { generateShades } from './shade-generation';
import { getShadePosition } from './shade-position';
import type { ScaleIssue, ScaleIssueCode } from './validate-scale';
import { validateScale } from './validate-scale';

/** Options accepted by `generateAdaptiveHarmony` and `tryGenerateAdaptiveHarmony`. */
export interface AdaptiveHarmonyOptions {
  /** Strict `#RGB` or `#RRGGBB` primary color; no trimming or coercion. */
  readonly primary: string;
  /** Optional: pin the primary to this shade, e.g. while dragging a color picker. */
  readonly slot?: Shade;
}

/** The analyzed primary color as included in the public result. */
export interface AdaptiveHarmonyPrimary {
  /** The caller's original input string. */
  readonly input: string;
  /** Uppercase `#RRGGBB`. */
  readonly normalized: string;
  /** Shade index assigned by dynamic position analysis (50..950). */
  readonly assignedShade: Shade;
  /**
   * OKLCH coordinates of the primary, rounded for cross-engine
   * reproducibility: `l` and `c` to 6 decimal places, `h` to 4 decimal
   * places (a hue that rounds to 360 is reported as 0). Rounding is
   * display-only: slot assignment, generation, and `isAchromatic` all use
   * the unrounded values, and generated HEX values are unaffected.
   */
  readonly oklch: {
    readonly l: number;
    readonly c: number;
    readonly h: number;
  };
  readonly isAchromatic: boolean;
}

/**
 * A warning surfaced from scale validation, stripped to plain data.
 *
 * `shade` is the shade the warning is about, or `null` (never `undefined`)
 * for a scale-wide warning such as `STEP_RATIO`. `value` is the measured
 * quantity rounded to 6 decimal places, `limit` is the threshold it was
 * compared against, and `shades` is the shade pair involved when the warning
 * concerns two adjacent shades (`STEP_RATIO`, `MIN_LIGHTNESS_STEP`).
 * Optional fields are omitted, never present with value `undefined`, so the
 * warning is JSON-safe.
 */
export interface AdaptiveHarmonyWarning {
  readonly code: ScaleIssueCode;
  readonly shade: Shade | null;
  readonly message: string;
  readonly value?: number;
  readonly limit?: number;
  readonly shades?: readonly [Shade, Shade];
}

/** Plain-data result of adaptive harmony generation. */
export interface AdaptiveHarmonyResult {
  readonly mode: 'adaptive-harmony';
  readonly primary: AdaptiveHarmonyPrimary;
  readonly shades: Readonly<Record<Shade, string>>;
  readonly metadata: {
    readonly colorSpace: 'OKLCH';
    readonly algorithmVersion: string;
    readonly warnings: readonly AdaptiveHarmonyWarning[];
  };
}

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

function isShade(value: unknown): value is Shade {
  return SHADES.some((shade) => shade === value);
}

function readOptions(
  options: unknown,
): Result<{ primary: unknown; slot: Shade | undefined }, ColorEngineError> {
  try {
    if (
      typeof options !== 'object' ||
      options === null ||
      Array.isArray(options) ||
      (Object.getPrototypeOf(options) !== Object.prototype &&
        Object.getPrototypeOf(options) !== null)
    ) {
      return {
        ok: false,
        error: invalidOptions(options, 'Options must be a plain object with only a "primary" key'),
      };
    }
    const keys = Reflect.ownKeys(options);
    if (!keys.includes('primary') || keys.some((key) => key !== 'primary' && key !== 'slot')) {
      return {
        ok: false,
        error: invalidOptions(options, 'Options must have exactly one "primary" key'),
      };
    }
    const primary = (options as Record<string, unknown>)['primary'];
    if (primary === undefined) {
      return {
        ok: false,
        error: invalidOptions(options, 'Options must include a "primary" value'),
      };
    }
    const slot = keys.includes('slot') ? (options as Record<string, unknown>)['slot'] : undefined;
    if (keys.includes('slot') && !isShade(slot)) {
      return { ok: false, error: invalidOptions(options, '"slot" must be one of 50..950') };
    }
    return { ok: true, value: { primary, slot: slot as Shade | undefined } };
  } catch {
    return { ok: false, error: invalidOptions(options, 'Options could not be inspected safely') };
  }
}

/** Round to a fixed number of decimal places for cross-engine reproducibility. */
function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function buildResult(
  parsed: ParsedHex,
  analysis: PrimaryAnalysis,
  slot: Shade,
  scale: ShadeScale,
  validationWarnings: readonly ScaleIssue[],
): AdaptiveHarmonyResult {
  const shades = {} as Record<Shade, string>;
  for (const shade of SHADES) {
    shades[shade] = scale[shade].hex;
  }

  const warnings: AdaptiveHarmonyWarning[] = validationWarnings.map((warning) => {
    const mapped: {
      code: ScaleIssueCode;
      shade: Shade | null;
      message: string;
      value?: number;
      limit?: number;
      shades?: readonly [Shade, Shade];
    } = {
      code: warning.code,
      shade: warning.shade ?? null,
      message: warning.message,
    };
    if (warning.value !== undefined) {
      mapped.value = roundTo(warning.value, 6);
    }
    if (warning.limit !== undefined) {
      mapped.limit = warning.limit;
    }
    if (warning.shades !== undefined) {
      mapped.shades = Object.freeze([...warning.shades] as [Shade, Shade]);
    }
    return Object.freeze(mapped) as AdaptiveHarmonyWarning;
  });

  const roundedHue = roundTo(analysis.oklch.h, 4);
  const primary: AdaptiveHarmonyPrimary = Object.freeze({
    input: parsed.input,
    normalized: parsed.normalized,
    assignedShade: slot,
    oklch: Object.freeze({
      l: roundTo(analysis.oklch.l, 6),
      c: roundTo(analysis.oklch.c, 6),
      h: roundedHue >= 360 ? 0 : roundedHue,
    }),
    isAchromatic: analysis.isAchromatic,
  });

  return Object.freeze({
    mode: 'adaptive-harmony',
    primary,
    shades: Object.freeze(shades),
    metadata: Object.freeze({
      colorSpace: 'OKLCH',
      algorithmVersion: ALGORITHM_VERSION,
      warnings: Object.freeze(warnings),
    }),
  });
}

function generateChecked(options: unknown): AdaptiveHarmonyResult {
  const read = readOptions(options);
  if (!read.ok) {
    throw read.error;
  }

  const parsed = parseHex(read.value.primary);
  if (!parsed.ok) {
    throw new ColorEngineError(
      'INVALID_PRIMARY',
      `Invalid primary color (${parsed.error.code}): ${parsed.error.message}`,
      { parseCode: parsed.error.code },
    );
  }

  const analysis = analyzePrimary(parsed.value);
  const slot = read.value.slot ?? getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed.value, analysis, slot);
  const validation = validateScale(scale, parsed.value, analysis, slot);
  if (!validation.ok) {
    throw new ColorEngineError(
      'SCALE_VALIDATION_FAILED',
      `Generated scale failed validation with ${validation.errors.length} error(s).`,
      { issues: validation.errors },
    );
  }

  return buildResult(parsed.value, analysis, slot, scale, validation.warnings);
}

/**
 * Generate an 11-shade adaptive harmony scale from a strict hex primary.
 *
 * Runs `parseHex -> analyzePrimary -> getShadePosition -> generateShades ->
 * validateScale` and returns a deeply frozen plain-data result. Throws
 * `ColorEngineError` for invalid options, invalid primary hex, validation
 * failures, or unexpected internal errors. Never throws a non-`ColorEngineError`.
 *
 * @example
 * ```ts
 * import { generateAdaptiveHarmony } from 'adaptive-harmony';
 *
 * const result = generateAdaptiveHarmony({ primary: '#6750A4' });
 * console.log(result.primary.assignedShade, result.shades[500]);
 * // 700 #9D85E7
 * ```
 */
export function generateAdaptiveHarmony(options: unknown): AdaptiveHarmonyResult {
  try {
    return generateChecked(options);
  } catch (error) {
    if (error instanceof ColorEngineError) {
      throw error;
    }
    throw new ColorEngineError(
      'INTERNAL_ERROR',
      'Unexpected failure while generating the adaptive harmony scale.',
      { cause: error },
    );
  }
}

/**
 * Non-throwing variant of `generateAdaptiveHarmony`.
 *
 * Always returns `{ ok: true, value }` or `{ ok: false, error }`, where `error`
 * is a `ColorEngineError`.
 *
 * @example
 * ```ts
 * import { tryGenerateAdaptiveHarmony } from 'adaptive-harmony';
 *
 * const result = tryGenerateAdaptiveHarmony({ primary: '#f60' });
 * if (result.ok) {
 *   console.log(result.value.shades[500]);
 * } else {
 *   console.error(result.error.code);
 * }
 * ```
 */
export function tryGenerateAdaptiveHarmony(
  options: unknown,
): Result<AdaptiveHarmonyResult, ColorEngineError> {
  try {
    return { ok: true, value: generateChecked(options) };
  } catch (error) {
    if (error instanceof ColorEngineError) {
      return { ok: false, error };
    }
    return {
      ok: false,
      error: new ColorEngineError(
        'INTERNAL_ERROR',
        'Unexpected failure while generating the adaptive harmony scale.',
        { cause: error },
      ),
    };
  }
}
