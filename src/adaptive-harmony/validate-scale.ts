import {
  linearRgbToOklab,
  oklabToLinearRgb,
  oklabToOklch,
  oklchToOklab,
  srgbToLinear,
} from '../core/color-conversion';
import { ACHROMATIC_EPSILON, isAchromatic, normalizeHue, oklabDistance } from '../core/color-math';
import type { LinearRgb, OKLCH, ParsedHex, Rgb255 } from '../core/color-types';
import { GAMUT_EPSILON } from '../core/gamut-mapping';
import {
  ANCHOR_LIGHTNESS,
  ENDPOINT_TOLERANCE,
  HEX_ROUNDTRIP_TOLERANCE,
  HUE_CHECK_MIN_CHROMA,
  HUE_DRIFT_MAX,
  INTENDED_HUE_TOLERANCE,
  MIN_LIGHTNESS_STEP,
  MIN_LIGHTNESS_STEP_ERROR,
  SHADES,
  STEP_RATIO_MAX,
} from './constants';
import type { Shade } from './constants';
import type { PrimaryAnalysis } from './analyze-primary';
import { shadeHue } from './hue-shift';
import type { ShadeColor } from './shade-generation';

export type ScaleIssueSeverity = 'error' | 'warning';

export type ScaleIssueCode =
  | 'STRUCTURE_INVALID'
  | 'ANCHOR_NOT_EXACT'
  | 'INTENDED_LIGHTNESS_ORDER'
  | 'HEX_LIGHTNESS_ORDER'
  | 'DUPLICATE_HEX'
  | 'OUT_OF_GAMUT'
  | 'HEX_ROUNDTRIP_DRIFT'
  | 'NEUTRAL_CHROMA'
  | 'MIN_LIGHTNESS_STEP'
  | 'MIN_LIGHTNESS_STEP_FLOOR'
  | 'STEP_RATIO'
  | 'HUE_MISMATCH'
  | 'HUE_DRIFT'
  | 'ENDPOINT_DEVIATION';

export interface ScaleIssue {
  code: ScaleIssueCode;
  severity: ScaleIssueSeverity;
  shade?: Shade;
  message: string;
  value?: number;
  /** Threshold the measured `value` is compared against (warnings only). */
  limit?: number;
  /** Shade pair involved in a warning, e.g. adjacent shades for a lightness step. */
  shades?: [Shade, Shade];
}

export interface ScaleValidationResult {
  ok: boolean;
  errors: ScaleIssue[];
  warnings: ScaleIssue[];
}

interface ResolvedShade {
  shade: Shade;
  color: ShadeColor;
  fromHex: OKLCH;
}

/** Uses the epsilon exported by gamut-mapping so `isInGamut` and validation agree. */
function isInGamutForValidation(color: OKLCH): boolean {
  const rgb: LinearRgb = oklabToLinearRgb(oklchToOklab(color));
  return [rgb.r, rgb.g, rgb.b].every(
    (channel) => channel >= -GAMUT_EPSILON && channel <= 1 + GAMUT_EPSILON,
  );
}

function issue(
  code: ScaleIssueCode,
  severity: ScaleIssueSeverity,
  message: string,
  shade?: Shade,
  value?: number,
  limit?: number,
  shades?: [Shade, Shade],
): ScaleIssue {
  const result: ScaleIssue = { code, severity, message };
  if (shade !== undefined) {
    result.shade = shade;
  }
  if (value !== undefined) {
    result.value = value;
  }
  if (limit !== undefined) {
    result.limit = limit;
  }
  if (shades !== undefined) {
    result.shades = shades;
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteOklch(value: unknown): value is OKLCH {
  if (!isRecord(value)) {
    return false;
  }
  const l = value['l'];
  const c = value['c'];
  const h = value['h'];
  return (
    typeof l === 'number' &&
    l >= 0 &&
    l <= 1 &&
    typeof c === 'number' &&
    Number.isFinite(c) &&
    c >= 0 &&
    typeof h === 'number' &&
    Number.isFinite(h)
  );
}

function isShadeColor(value: unknown): value is ShadeColor {
  if (!isRecord(value)) {
    return false;
  }
  const hex = value['hex'];
  return typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/u.test(hex) && isFiniteOklch(value['oklch']);
}

function isParsedShape(value: unknown): value is ParsedHex {
  if (!isRecord(value)) {
    return false;
  }
  const normalized = value['normalized'];
  const rgb = value['rgb'];
  return (
    typeof normalized === 'string' &&
    /^#[0-9A-F]{6}$/u.test(normalized) &&
    isRecord(rgb) &&
    ['r', 'g', 'b'].every((channel) => {
      const component = rgb[channel];
      return (
        typeof component === 'number' &&
        Number.isInteger(component) &&
        component >= 0 &&
        component <= 255
      );
    })
  );
}

function isPrimaryAnalysis(value: unknown): value is PrimaryAnalysis {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value['isAchromatic'] === 'boolean' && isFiniteOklch(value['oklch']);
}

function isShade(value: unknown): value is Shade {
  return SHADES.some((shade) => shade === value);
}

/** Shortest angular distance between two hues, with wrap-around at 360. */
function hueDriftDegrees(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

/** Safe, bounded excerpt of an arbitrary input for defensive failure messages. */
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

function failStructure(message: string): ScaleValidationResult {
  return { ok: false, errors: [issue('STRUCTURE_INVALID', 'error', message)], warnings: [] };
}

function validateScaleChecked(
  scale: unknown,
  parsed: ParsedHex,
  analysis: PrimaryAnalysis,
  slot: Shade,
): ScaleValidationResult {
  if (!isRecord(scale)) {
    return failStructure('Scale must be an object.');
  }

  const keys = Object.keys(scale);
  if (keys.length !== SHADES.length || !SHADES.every((shade) => String(shade) in scale)) {
    return failStructure('Scale must contain exactly the 11 shade keys (50..950).');
  }

  if (!isParsedShape(parsed)) {
    return failStructure('Parsed primary must have a normalized #RRGGBB hex and rgb channels.');
  }
  if (!isPrimaryAnalysis(analysis)) {
    return failStructure('Primary analysis must have isAchromatic and a finite oklch.');
  }
  if (!isShade(slot)) {
    return failStructure('Slot must be one of the 11 shades (50..950).');
  }

  const resolved: ResolvedShade[] = [];
  for (const shade of SHADES) {
    const value = scale[String(shade)];
    if (!isShadeColor(value)) {
      return failStructure(
        `Shade ${shade} must have a valid #RRGGBB hex and finite oklch {l,c,h}.`,
      );
    }
    const hex = value.hex;
    const rgb: Rgb255 = {
      r: Number.parseInt(hex.slice(1, 3), 16),
      g: Number.parseInt(hex.slice(3, 5), 16),
      b: Number.parseInt(hex.slice(5, 7), 16),
    };
    const fromHex = oklabToOklch(linearRgbToOklab(srgbToLinear(rgb)));
    resolved.push({ shade, color: value, fromHex });
  }

  const errors: ScaleIssue[] = [];
  const warnings: ScaleIssue[] = [];
  const byShade = new Map<Shade, ResolvedShade>(resolved.map((entry) => [entry.shade, entry]));
  const entryAt = (shade: Shade): ResolvedShade => byShade.get(shade) as ResolvedShade;

  // 2. Anchor exact.
  const slotEntry = entryAt(slot);
  if (slotEntry.color.hex !== parsed.normalized) {
    errors.push(
      issue(
        'ANCHOR_NOT_EXACT',
        'error',
        `Slot ${slot} hex must equal the normalized primary hex.`,
        slot,
      ),
    );
  }

  // 3. Intended L strictly decreasing 50 -> 950.
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = entryAt(SHADES[index - 1] as Shade);
    const curr = entryAt(SHADES[index] as Shade);
    if (!(curr.color.oklch.l < prev.color.oklch.l)) {
      errors.push(
        issue(
          'INTENDED_LIGHTNESS_ORDER',
          'error',
          `Intended lightness must decrease from shade ${prev.shade} to ${curr.shade}.`,
          curr.shade,
          curr.color.oklch.l,
        ),
      );
    }
  }

  // 4. L re-derived from final HEX strictly decreasing.
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = entryAt(SHADES[index - 1] as Shade);
    const curr = entryAt(SHADES[index] as Shade);
    if (!(curr.fromHex.l < prev.fromHex.l)) {
      errors.push(
        issue(
          'HEX_LIGHTNESS_ORDER',
          'error',
          `HEX-derived lightness must decrease from shade ${prev.shade} to ${curr.shade}.`,
          curr.shade,
          curr.fromHex.l,
        ),
      );
    }
  }

  // 5. Duplicate HEX (case-insensitive).
  const seen = new Map<string, Shade>();
  for (const entry of resolved) {
    const key = entry.color.hex.toUpperCase();
    const existing = seen.get(key);
    if (existing !== undefined) {
      errors.push(
        issue(
          'DUPLICATE_HEX',
          'error',
          `Duplicate hex ${key} (also used by shade ${existing}).`,
          entry.shade,
        ),
      );
    } else {
      seen.set(key, entry.shade);
    }
  }

  // 6. Every intended OKLCH passes isInGamut.
  for (const entry of resolved) {
    if (!isInGamutForValidation(entry.color.oklch)) {
      errors.push(
        issue(
          'OUT_OF_GAMUT',
          'error',
          `Intended OKLCH for shade ${entry.shade} is out of gamut.`,
          entry.shade,
        ),
      );
    }
  }

  // 7. OKLab round-trip distance from final HEX.
  for (const entry of resolved) {
    const distance = oklabDistance(entry.color.oklch, entry.fromHex);
    if (distance > HEX_ROUNDTRIP_TOLERANCE) {
      errors.push(
        issue(
          'HEX_ROUNDTRIP_DRIFT',
          'error',
          `HEX round-trip drift for shade ${entry.shade} exceeds tolerance.`,
          entry.shade,
          distance,
        ),
      );
    }
  }

  // 8. Achromatic scale chroma: every shade of a truly achromatic primary must
  // have c < ACHROMATIC_EPSILON. Tinted grays are chromatic and are not checked.
  if (analysis.isAchromatic) {
    for (const entry of resolved) {
      if (!isAchromatic(entry.color.oklch.c)) {
        errors.push(
          issue(
            'NEUTRAL_CHROMA',
            'error',
            `Achromatic scale shade ${entry.shade} must have c < ${ACHROMATIC_EPSILON}.`,
            entry.shade,
            entry.color.oklch.c,
          ),
        );
      }
    }
  }

  // 9. Adjacent lightness steps from FINAL HEX L: hard error floor and warning.
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = entryAt(SHADES[index - 1] as Shade);
    const curr = entryAt(SHADES[index] as Shade);
    const step = Math.abs(prev.fromHex.l - curr.fromHex.l);
    if (step < MIN_LIGHTNESS_STEP_ERROR) {
      errors.push(
        issue(
          'MIN_LIGHTNESS_STEP_FLOOR',
          'error',
          `Final HEX lightness step between ${prev.shade} and ${curr.shade} is below the floor.`,
          curr.shade,
          step,
        ),
      );
    } else if (step < MIN_LIGHTNESS_STEP) {
      warnings.push(
        issue(
          'MIN_LIGHTNESS_STEP',
          'warning',
          `Shades ${prev.shade} and ${curr.shade} are only ${step.toFixed(6)} apart in lightness (minimum ${MIN_LIGHTNESS_STEP}), so they may look nearly identical.`,
          curr.shade,
          step,
          MIN_LIGHTNESS_STEP,
          [prev.shade, curr.shade],
        ),
      );
    }
  }

  // 10. Largest/smallest normalized adjacent OKLab distance from final HEX colors
  // (distance divided by the anchor lightness step for that shade pair).
  const normalizedSteps: Array<{ value: number; shades: [Shade, Shade] }> = [];
  for (let index = 1; index < SHADES.length; index += 1) {
    const prev = entryAt(SHADES[index - 1] as Shade);
    const curr = entryAt(SHADES[index] as Shade);
    const anchorStep = ANCHOR_LIGHTNESS[prev.shade] - ANCHOR_LIGHTNESS[curr.shade];
    // ANCHOR_LIGHTNESS is strictly decreasing across SHADES, so this division-by-zero
    // guard is unreachable with the shipped constants (v8 ignore: defensive guard).
    /* v8 ignore next 2 */
    if (anchorStep <= 0) {
      continue;
    }
    normalizedSteps.push({
      value: oklabDistance(prev.fromHex, curr.fromHex) / anchorStep,
      shades: [prev.shade, curr.shade],
    });
  }
  const positiveSteps = normalizedSteps.filter((step) => step.value > 0);
  if (positiveSteps.length > 0) {
    const largest = positiveSteps.reduce((best, step) => (step.value > best.value ? step : best));
    const smallest = positiveSteps.reduce((best, step) => (step.value < best.value ? step : best));
    const ratio = largest.value / smallest.value;
    if (ratio > STEP_RATIO_MAX) {
      warnings.push(
        issue(
          'STEP_RATIO',
          'warning',
          `The largest lightness step, between shades ${largest.shades[0]} and ${largest.shades[1]}, is ${ratio.toFixed(4)} times the smallest step (limit ${STEP_RATIO_MAX}), so the scale may look uneven.`,
          undefined,
          ratio,
          STEP_RATIO_MAX,
          largest.shades,
        ),
      );
    }
  }

  // 11a. Intended hue must equal the primary hue (error) for chromatic shades.
  for (const entry of resolved) {
    if (entry.shade === slot || entry.color.oklch.c < ACHROMATIC_EPSILON) {
      continue;
    }
    const drift = hueDriftDegrees(
      entry.color.oklch.h,
      shadeHue(analysis.oklch.h, analysis.oklch.l, entry.shade),
    );
    if (drift > INTENDED_HUE_TOLERANCE) {
      errors.push(
        issue(
          'HUE_MISMATCH',
          'error',
          `Intended hue for shade ${entry.shade} differs from the primary hue.`,
          entry.shade,
          drift,
        ),
      );
    }
  }

  // 11b. Final HEX hue drift from the primary hue (warning), with wrap-around at 360.
  for (const entry of resolved) {
    if (entry.shade === slot || entry.color.oklch.c < HUE_CHECK_MIN_CHROMA) {
      continue;
    }
    const drift = hueDriftDegrees(
      entry.fromHex.h,
      shadeHue(analysis.oklch.h, analysis.oklch.l, entry.shade),
    );
    if (drift > HUE_DRIFT_MAX) {
      warnings.push(
        issue(
          'HUE_DRIFT',
          'warning',
          `Shade ${entry.shade} drifts ${drift.toFixed(1)} degrees in hue from your primary after rounding to HEX (limit ${HUE_DRIFT_MAX}).`,
          entry.shade,
          drift,
          HUE_DRIFT_MAX,
        ),
      );
    }
  }

  // 12. Endpoint lightness deviation from anchor L (final HEX, excluding the slot).
  if (slot !== 50) {
    const deviation = Math.abs(entryAt(50).fromHex.l - ANCHOR_LIGHTNESS[50]);
    if (deviation > ENDPOINT_TOLERANCE) {
      errors.push(
        issue(
          'ENDPOINT_DEVIATION',
          'error',
          'Final HEX lightness for shade 50 deviates too far from its anchor.',
          50,
          deviation,
        ),
      );
    }
  }
  if (slot !== 950) {
    const deviation = Math.abs(entryAt(950).fromHex.l - ANCHOR_LIGHTNESS[950]);
    if (deviation > ENDPOINT_TOLERANCE) {
      errors.push(
        issue(
          'ENDPOINT_DEVIATION',
          'error',
          'Final HEX lightness for shade 950 deviates too far from its anchor.',
          950,
          deviation,
        ),
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Validate a generated scale. Pure: never throws, never mutates inputs, and
 * returns STRUCTURE_INVALID for any malformed argument or unexpected failure.
 * Structural failures stop validation immediately; all other checks accumulate.
 */
export function validateScale(
  scale: unknown,
  parsed: ParsedHex,
  analysis: PrimaryAnalysis,
  slot: Shade,
): ScaleValidationResult {
  try {
    return validateScaleChecked(scale, parsed, analysis, slot);
  } catch {
    return failStructure(`Malformed input (${previewOf(scale)}): scale validation aborted.`);
  }
}
