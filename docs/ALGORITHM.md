# Algorithm reference

`designers-room-engine` generates an 11-shade adaptive harmony scale in OKLCH
from one strict `#RGB`/`#RRGGBB` primary. Every step is pure and deterministic;
no randomness, platform globals, or runtime dependencies are used.

## Pipeline

```
options (unknown)
  â”‚
  â”œâ”€ 1. options contract   â†’ plain object, exactly one own key "primary"
  â”‚                           failure â‡’ ColorEngineError('INVALID_OPTIONS')
  â”‚
  â”œâ”€ 2. parseHex           â†’ ParsedHex { input, normalized, rgb }
  â”‚                           failure â‡’ ColorEngineError('INVALID_PRIMARY', parseCode)
  â”‚
  â”œâ”€ 3. analyzePrimary     â†’ OKLCH { l, c, h }, isAchromatic, inGamut
  â”‚                           sRGB â†’ linear sRGB â†’ OKLab â†’ OKLCH (D65)
  â”‚
  â”œâ”€ 4. getShadePosition   â†’ assignedShade (50..950) via POSITION_THRESHOLDS
  â”‚
  â”œâ”€ 5. generateShades     â†’ 11 ShadeColor { hex, oklch }
  â”‚      â”œâ”€ lightness: piecewise linear rescale of ANCHOR_LIGHTNESS
  â”‚      â”‚    lighter end [50..slot] anchors at L=0.97
  â”‚      â”‚    darker end [slot..950] anchors at L=0.18
  â”‚      â”œâ”€ chroma: C_primary_eff * clamp(CHROMA_WEIGHTS[shade]/CHROMA_WEIGHTS[slot], 0, 1.5)
  â”‚      â”‚    with C_primary_eff = C_primary * smoothstep(L_primary, 0.1, 0.2)
  â”‚      â”œâ”€ hue: primary hue (unchanged; achromatic primaries use C=0)
  â”‚      â”œâ”€ gamut: fitChromaToGamut (chroma-only reduction, first-exit root)
  â”‚      â””â”€ slot: exact normalized input HEX and primary OKLCH (no recomputation)
  â”‚
  â”œâ”€ 6. validateScale      â†’ { ok, errors, warnings }
  â”‚      failures â‡’ ColorEngineError('SCALE_VALIDATION_FAILED', issues)
  â”‚
  â””â”€ 7. buildResult        â†’ deeply frozen AdaptiveHarmonyResult
         primary.oklch rounded (l/c 6dp, h 4dp; hue >= 360 becomes 0)
         warnings mapped to plain-data { code, shade: Shade | null, message, value?, limit?, shades? }
```

Unexpected exceptions anywhere in steps 2â€“7 become
`ColorEngineError('INTERNAL_ERROR', cause)`. `tryGenerateAdaptiveHarmony` wraps
the same pipeline and converts any `ColorEngineError` into `{ ok: false, error }`.

## Public numbers and warnings

`buildResult` rounds the public `primary.oklch` for cross-engine
reproducibility: `l` and `c` to 6 decimal places, `h` to 4 decimal places,
with a hue that rounds to 360 reported as 0. `isAchromatic` is computed from
the unrounded chroma, and slot assignment, generation, and every HEX value
use the unrounded pipeline values.

Validation warnings become `AdaptiveHarmonyWarning` objects
`{ code, shade, message, value?, limit?, shades? }`: `shade` is `null` (never
`undefined`) for the scale-wide `STEP_RATIO` warning, `value` is the measured
quantity rounded to 6 decimal places, `limit` is its threshold, and `shades`
is the adjacent pair for `MIN_LIGHTNESS_STEP` and `STEP_RATIO`. Messages are
plain language with the numbers, for example "Shade 900 drifts 5.2 degrees in
hue from your primary after rounding to HEX (limit 5)."

## Color math constants

| Constant                                                                                         | Value                                                                                                                 | Source                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OKLab matrices (`LINEAR_SRGB_TO_LMS`, `LMS_TO_OKLAB`, `OKLAB_TO_LMS`, `LMS_TO_LINEAR_SRGB`)      | see `src/core/color-conversion.ts`                                                                                    | BjÃ¶rn Ottosson, _A perceptual color space for image processing_ (2020), https://bottosson.github.io/posts/oklab/                                                                                                                                                                  |
| sRGB transfer curve (`0.04045`, `12.92`, `0.055`, `1.055`, `2.4`, `0.0031308`), `SRGB_MAX = 255` | see `src/core/color-conversion.ts`                                                                                    | IEC 61966-2-1 sRGB standard.                                                                                                                                                                                                                                                       |
| `ACHROMATIC_EPSILON`                                                                             | `1e-6`                                                                                                                | Full 16,777,216-color audit (`src/core/color-math.ts`): max chroma of exact grays is `3.7e-8`, min chroma of any non-gray is `1.06e-3`; `1e-6` sits in that empty gap.                                                                                                             |
| `GAMUT_EPSILON`                                                                                  | `1e-6`                                                                                                                | Stage 2 gamut-mapping validation: shared float-noise band for gamut fitting and validation (`isInGamut`, `isInGamutForValidation`).                                                                                                                                                |
| `FLOAT_NOISE_EPSILON`                                                                            | `1e-12`                                                                                                               | Stage 2 conversion audit: linear-channel clamp threshold for tiny negative float noise.                                                                                                                                                                                            |
| `MAX_CHROMA_CAP`                                                                                 | `0.5`                                                                                                                 | Stage 2 gamut audit (`src/core/gamut-mapping.ts`): sRGB never requires chroma above 0.5.                                                                                                                                                                                           |
| `GAMUT_FIT_TOLERANCE`                                                                            | `1e-6`                                                                                                                | Stage 2 maximality probe: `c + 2*tolerance` must exit gamut.                                                                                                                                                                                                                       |
| `EXIT_PROBE = 1e-12`, `ROOT_BACKOFF = 1e-9`, 40 bisection iterations                             | `src/core/gamut-mapping.ts`                                                                                           | Stage 2 numerical stability audit for first-exit cubic roots.                                                                                                                                                                                                                      |
| `SHADES`                                                                                         | `[50,100,200,300,400,500,600,700,800,900,950]`                                                                        | Tailwind-style 11-step scale.                                                                                                                                                                                                                                                      |
| `ANCHOR_LIGHTNESS`                                                                               | `50:0.97, 100:0.94, 200:0.89, 300:0.83, 400:0.75, 500:0.67, 600:0.58, 700:0.48, 800:0.37, 900:0.26, 950:0.18`         | Stage 2 anchor design (`docs/stage2-fix-report.md`); strictly decreasing, endpoints matched to OKLab lightness of near-white/near-black sRGB.                                                                                                                                      |
| `CHROMA_WEIGHTS`                                                                                 | `0.15, 0.3, 0.5, 0.7, 0.88, 1, 1, 0.92, 0.8, 0.65, 0.5`                                                               | Stage 4 model A weight profile selected for perceptual chroma distribution (`docs/stage4-final-report.md`).                                                                                                                                                                        |
| `CHROMA_RATIO_CAP`                                                                               | `1.5`                                                                                                                 | Stage 4 model A selection: caps chroma amplification from low-weight slots (`docs/stage4-final-report.md`).                                                                                                                                                                        |
| `DARK_CHROMA_TRUST_LO`, `DARK_CHROMA_TRUST_HI`                                                   | `0.1`, `0.2`                                                                                                          | Stage 4 dark-end smoothstep audit (`docs/stage4-final-report.md`): `hi=0.2` gives `0.000000` OKLab delta vs undamped model A for `L >= 0.20` over 199,372 random primaries; `lo=0.1` collapses noisy chroma in the `#000000..#040404` neighborhood while preserving slot identity. |
| `POSITION_EPSILON`                                                                               | `1e-9`                                                                                                                | Float-noise tolerance for shade-boundary comparisons (not a rounding grid); Stage 3 positioning audit.                                                                                                                                                                             |
| `POSITION_THRESHOLDS`                                                                            | `50:0.955, 100:0.915, 200:0.86, 300:0.79, 400:0.71, 500:0.625, 600:0.53, 700:0.425, 800:0.315, 900:0.22` (else `950`) | Stage 3 boundary calibration so each shade's anchor lightness sits near the center of its interval (`docs/stage5-candidates-survey.md`, `tests/adaptive-harmony/shade-position.test.ts`).                                                                                          |
| `LIGHTEST_SHADE`, `DARKEST_SHADE`                                                                | `50`, `950`                                                                                                           | Light/dark piecewise rescale endpoints.                                                                                                                                                                                                                                            |
| `ALGORITHM_VERSION`                                                                              | `'1.0.0'`                                                                                                             | Stage 6 public output version; bump and regenerate `tests/regression/golden.json` on any output-affecting change.                                                                                                                                                                  |

## Validation constants

All thresholds below were calibrated against the full 16,777,216-color sweep
(`scripts/audit/audit-stage5-calibration.ts`, `scripts/audit/audit-stage5-calibration-report.txt`,
`docs/stage5-audit-report.md`, `docs/stage5-final-report.md`), with 0 errors over
the entire sRGB space.

| Constant                   | Value   | Audit source                                                                                                                                                 |
| -------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HEX_ROUNDTRIP_TOLERANCE`  | `0.005` | Check 7: OKLab distance between intended OKLCH and final HEX over 184,549,376 shades â€” p99 `0.001863`, max `0.003029`.                                     |
| `MIN_LIGHTNESS_STEP_ERROR` | `0.008` | Check 9 hard floor: min final-HEX adjacent Î”L `0.013557`, 0 scales below `0.008`.                                                                           |
| `MIN_LIGHTNESS_STEP`       | `0.02`  | Check 9 warning: p0.1 `0.018725`, 27,525 scales below `0.020`, 930 below `0.015`.                                                                            |
| `STEP_RATIO_MAX`           | `4`     | Check 10 warning on normalized final-HEX adjacent OKLab distance (`distance / anchor Î”L`): p99 `3.0675`, p99.9 `4.4465`, max `6.176314`, 29,222 scales > 4. |
| `HUE_CHECK_MIN_CHROMA`     | `0.02`  | Check 11b chroma gate: final-HEX hue drift > 5Â° occurs in 1,588 shade samples at intended `c >= 0.020`, and 0 at `c >= 0.030`.                              |
| `HUE_DRIFT_MAX`            | `5`     | Check 11b warning: final-HEX hue drift p99 `1.8945Â°` at `c >= 0.020` (max `6.715754Â°`), 0 samples > 5Â° at `c >= 0.030`.                                   |
| `INTENDED_HUE_TOLERANCE`   | `1e-6`  | Check 11a error: intended-hue drift exact max `0.000000Â°` over 154,177,623 non-slot samples; `1e-6Â°` allows float noise.                                   |
| `ENDPOINT_TOLERANCE`       | `0.01`  | Check 12 error: final-HEX endpoint deviation max `0.001491` (shade 50) and `0.002412` (shade 950), giving >4Ã— headroom.                                     |

## Validation checks

| #   | Check                                                                                                         | Severity        | Code                                              |
| --- | ------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------- |
| â€” | Structural guard (finite `l âˆˆ [0,1]`, `c >= 0`, finite `h`, `#RRGGBB`, 11 keys, valid parsed/analysis/slot) | error           | `STRUCTURE_INVALID`                               |
| 2   | Slot HEX equals normalized primary HEX                                                                        | error           | `ANCHOR_NOT_EXACT`                                |
| 3   | Intended OKLCH lightness strictly decreasing                                                                  | error           | `INTENDED_LIGHTNESS_ORDER`                        |
| 4   | Final-HEX lightness strictly decreasing                                                                       | error           | `HEX_LIGHTNESS_ORDER`                             |
| 5   | No duplicate final HEX (case-insensitive)                                                                     | error           | `DUPLICATE_HEX`                                   |
| 6   | Every intended OKLCH is in sRGB gamut                                                                         | error           | `OUT_OF_GAMUT`                                    |
| 7   | Final-HEX round-trip OKLab drift <= `HEX_ROUNDTRIP_TOLERANCE`                                                 | error           | `HEX_ROUNDTRIP_DRIFT`                             |
| 8   | Achromatic primary yields achromatic shades                                                                   | error           | `NEUTRAL_CHROMA`                                  |
| 9   | Final-HEX adjacent Î”L below floor / below warning minimum                                                    | error / warning | `MIN_LIGHTNESS_STEP_FLOOR` / `MIN_LIGHTNESS_STEP` |
| 10  | Normalized final-HEX max/min step ratio > `STEP_RATIO_MAX`                                                    | warning         | `STEP_RATIO`                                      |
| 11a | Intended hue mismatch on chromatic non-slot shades                                                            | error           | `HUE_MISMATCH`                                    |
| 11b | Final-HEX hue drift > `HUE_DRIFT_MAX` at intended `c >= HUE_CHECK_MIN_CHROMA`                                 | warning         | `HUE_DRIFT`                                       |
| 12  | Final-HEX endpoint lightness deviation from `ANCHOR_LIGHTNESS[50]` / `[950]`                                  | error           | `ENDPOINT_DEVIATION`                              |

Hue comparisons are circular (shortest angular distance modulo 360Â°).
Structural failures abort validation immediately and return
`{ ok: false, errors: [STRUCTURE_INVALID], warnings: [] }`.

## Known contract boundaries

Documented in `docs/stage4-final-report.md`:

1. A literal "total OKLab distance <= 0.03 from `#000000` for every color in the
   `#000000..#040404` neighborhood" is incompatible with exact slot identity:
   `#040404` at shade 950 is `0.106681` OKLab units from `#000000`. The engine
   preserves exact slot identity and bounds derived-shade chroma drift instead.
2. For `#6750A4`, shade chroma targets 50â€“300 match the intended pre-gamut
   chroma; final output is gamut-fitted, so final chroma can be lower.
