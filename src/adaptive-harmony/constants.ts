/**
 * Public algorithm version. Bump on any change that alters generated shades,
 * validation outcomes, or the result shape, and regenerate
 * `tests/regression/golden.json` with `scripts/update-golden.ts`.
 */
export const ALGORITHM_VERSION = '2.0.0';

export const SHADES = Object.freeze([
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950,
] as const);

export type Shade = (typeof SHADES)[number];

export const ANCHOR_LIGHTNESS: Readonly<Record<Shade, number>> = Object.freeze({
  50: 0.97,
  100: 0.94,
  200: 0.89,
  300: 0.83,
  400: 0.75,
  500: 0.67,
  600: 0.58,
  700: 0.48,
  800: 0.37,
  900: 0.26,
  950: 0.18,
});

export const CHROMA_WEIGHTS: Readonly<Record<Shade, number>> = Object.freeze({
  50: 0.15,
  100: 0.3,
  200: 0.5,
  300: 0.7,
  400: 0.88,
  500: 1.0,
  600: 1.0,
  700: 0.92,
  800: 0.8,
  900: 0.65,
  950: 0.5,
});

/**
 * Dark-end chroma trust (smoothstep) for derived shades.
 *
 * Very dark primaries (L near 0) have unstable/noisy chroma in OKLCH: a 1-code
 * RGB nudge can swing C and hue a lot, which model A then amplifies across the
 * whole ramp (Spike C: max same-slot distance 0.274 in #000000 neighborhood,
 * driven by chroma, not lightness). We damp derived-shade chroma by
 *   C_eff = C_primary * smoothstep(L_primary, lo, hi)
 * and keep the slot's exact HEX/OKLCH untouched. Lightness is NOT damped.
 *
 * Range [0.10, 0.20] (smallest/cleanest range satisfying target (b) and the
 * chroma-stability goal for the 0..4 neighborhood):
 * - hi=0.20 => trust=1 for all L >= 0.20, so no scale changes at all for
 *   L >= 0.20. Measured: max OKLab delta vs undamped model A = 0.000000 over
 *   199,372 random primaries with L >= 0.20 (seed 0x5EEDC0DE). Satisfies (b).
 * - lo=0.10 => trust=0 for most of the 0..4 RGB neighborhood (max L there is
 *   ~0.10668, so trust <= 0.008; #040004 L=0.0749 has trust 0). This removes
 *   chroma-driven instability: max DERIVED-shade chroma delta vs #000000 in
 *   0..4 is 0.00011 (<= 0.0003); the only larger chroma delta (0.0344 at
 *   #040004 shade 950) is the preserved slot's own exact input chroma.
 *   Before damping, derived chroma swings were up to ~0.034 and drove large
 *   OKLab instability. Satisfies the chroma component of (a).
 * - Slot identity is preserved (contract). Because the slot carries the
 *   input's own lightness, the TOTAL max shade distance vs #000000 in 0..4 is
 *   0.10668 (at #040404 shade 950 = the slot itself, L delta 0.10668, C delta 0).
 *   Excluding slot shades: max 0.0959 (lightness-rescaled, chroma ~0). The
 *   literal "<= 0.03 total OKLab distance" is incompatible with slot identity
 *   for this neighborhood; chroma delta is <= 0.03 and same-slot perturbation
 *   max in 0..4 is 0.0615 (driven by the 1-code lightness jump at the slot).
 * - Smoothstep (C1) avoids a hard kink in the chroma profile.
 * - No damping near white (only this low-L range is affected).
 */
export const DARK_CHROMA_TRUST_LO = 0.1;
export const DARK_CHROMA_TRUST_HI = 0.2;

export const CHROMA_RATIO_CAP = 1.5;

/**
 * Validation thresholds (Stage 5 full-space calibration over all 16,777,216
 * generated scales; see docs/stage5-audit-report.md and docs/stage5-final-report.md).
 */
/** Audit: max final-HEX OKLab round-trip distance 0.003029 over 184,549,376 shade samples (p99 0.001863). */
export const HEX_ROUNDTRIP_TOLERANCE = 0.005;
/** Audit: final-HEX adjacent L step p0.1 0.018725, min 0.013557; 27,525 scales fell below 0.020. */
export const MIN_LIGHTNESS_STEP = 0.02;
/** Audit: final-HEX adjacent L step min 0.013557 and 0 scales below 0.008; hard error floor with headroom. */
export const MIN_LIGHTNESS_STEP_ERROR = 0.008;
/** Audit: normalized max/min final-HEX step ratio p99 3.0675, p99.9 4.4465, max 6.176314; 29,222 scales > 4. */
export const STEP_RATIO_MAX = 4;
/** Audit: final-HEX hue drift >5° occurs in 1,588 shade samples at intended c >= 0.020 (0 at c >= 0.030). */
export const HUE_CHECK_MIN_CHROMA = 0.02;
/** Audit: final-HEX hue drift p99 1.8945°, max 6.715754° at intended c >= 0.020 (0 samples > 5° at c >= 0.030). */
export const HUE_DRIFT_MAX = 5;
/** Audit: intended-hue drift exact max 0.000000° over 144,582,054 non-slot samples; 1e-6° allows float noise. */
export const INTENDED_HUE_TOLERANCE = 1e-6;
/** Audit: final-HEX endpoint deviation max 0.001491 (shade 50) and 0.002412 (shade 950), so 0.01 gives >4x headroom. */
export const ENDPOINT_TOLERANCE = 0.01;

/** Float-noise tolerance for shade boundary comparisons (not a rounding grid). */
export const POSITION_EPSILON = 1e-9;

/**
 * Lower-bound thresholds in lightness units, lightest shade first.
 * A lightness within POSITION_EPSILON of min, or above it, belongs to that
 * shade (first match wins). Values below the last threshold map to shade 950.
 */
export const POSITION_THRESHOLDS: ReadonlyArray<
  Readonly<{
    shade: Exclude<Shade, 950>;
    min: number;
  }>
> = Object.freeze([
  Object.freeze({ shade: 50, min: 0.955 }),
  Object.freeze({ shade: 100, min: 0.915 }),
  Object.freeze({ shade: 200, min: 0.86 }),
  Object.freeze({ shade: 300, min: 0.79 }),
  Object.freeze({ shade: 400, min: 0.71 }),
  Object.freeze({ shade: 500, min: 0.625 }),
  Object.freeze({ shade: 600, min: 0.53 }),
  Object.freeze({ shade: 700, min: 0.425 }),
  Object.freeze({ shade: 800, min: 0.315 }),
  Object.freeze({ shade: 900, min: 0.22 }),
]);

export const DARKEST_SHADE: Shade = 950;
export const LIGHTEST_SHADE: Shade = 50;

/** Darker shades of yellow primaries rotate toward orange (see hue-shift.ts). */
export const YELLOW_HUE_CENTER = 100;
export const YELLOW_HUE_HALF_WIDTH = 40;
export const YELLOW_HUE_MAX_SHIFT = 40;
export const YELLOW_SHIFT_L_LO = 0.25;
export const YELLOW_SHIFT_L_HI = 0.9;
