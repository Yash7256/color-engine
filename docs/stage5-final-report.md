# Stage 5 final report

## Scope

- Changed: `src/adaptive-harmony/validate-scale.ts`, `src/adaptive-harmony/constants.ts`, `src/adaptive-harmony/index.ts`, `src/index.ts`, validation tests/scripts/docs.
- No shade-generation changes. `validateScale` remains total (never throws), returns structured issues with `code`, `severity`, optional `shade`/`value`, `message`, and structural failures return `{ ok: false, errors: [STRUCTURE_INVALID], warnings: [] }`.

## Checks / constants (audit-calibrated)

All new thresholds are defined only in `src/adaptive-harmony/constants.ts` with comments citing the calibration data.

| Constant                   | Value | Audit basis                                                                                       |
| -------------------------- | ----: | ------------------------------------------------------------------------------------------------- |
| `HEX_ROUNDTRIP_TOLERANCE`  | 0.005 | max final-HEX OKLab round-trip distance 0.003029 (p99 0.001863), 184,549,376 samples              |
| `MIN_LIGHTNESS_STEP`       |  0.02 | final-HEX adjacent L min 0.013557, p0.1 0.018725; 27,525 scales < 0.02                            |
| `MIN_LIGHTNESS_STEP_ERROR` | 0.008 | hard floor below observed min 0.013557; 0 scales < 0.008                                          |
| `STEP_RATIO_MAX`           |     4 | normalized final-HEX max/min step ratio p99 3.0675, p99.9 4.4465, max 6.176314; 29,222 scales > 4 |
| `HUE_CHECK_MIN_CHROMA`     |  0.02 | intended-chroma gate for final-HEX hue drift (captures 1,588 samples > 5°, missed by 0.03 gate)   |
| `HUE_DRIFT_MAX`            |     5 | final-HEX hue drift p99 1.8945° at c>=0.02; 0 samples > 5° at c>=0.03, 1,588 at c>=0.02           |
| `INTENDED_HUE_TOLERANCE`   |  1e-6 | intended-hue drift exact max 0.000000° over non-slot samples                                      |
| `ENDPOINT_TOLERANCE`       |  0.01 | final-HEX endpoint deviation max 0.001491 (shade 50), 0.002412 (shade 950)                        |

Check behavior:

- Check 7: error `HEX_ROUNDTRIP_DRIFT` when OKLab distance(final HEX, intended OKLCH) > `HEX_ROUNDTRIP_TOLERANCE`.
- Check 9 (final-HEX L): error `MIN_LIGHTNESS_STEP_FLOOR` when step < `MIN_LIGHTNESS_STEP_ERROR`; else warning `MIN_LIGHTNESS_STEP` when step < `MIN_LIGHTNESS_STEP`.
- Check 10 (final-HEX): normalized adjacent step = OKLab distance / anchor lightness step; warning `STEP_RATIO` when max/min > `STEP_RATIO_MAX`; division-by-zero guarded.
- Check 11a (intended): error `HUE_MISMATCH` for non-slot shades with intended `c >= ACHROMATIC_EPSILON` when intended hue differs from primary hue by > `INTENDED_HUE_TOLERANCE` (circular).
- Check 11b (final HEX): warning `HUE_DRIFT` for non-slot shades with intended `c >= HUE_CHECK_MIN_CHROMA` when final-HEX hue differs from primary hue by > `HUE_DRIFT_MAX` (circular).
- Check 12 (final HEX): error `ENDPOINT_DEVIATION` when shade 50 (slot != 50) deviates from `ANCHOR_LIGHTNESS[50]` by > `ENDPOINT_TOLERANCE`, or shade 950 (slot != 950) deviates from `ANCHOR_LIGHTNESS[950]` by > `ENDPOINT_TOLERANCE`.

## Fault detection matrix

Source: `scripts/audit/audit-stage5-faults.ts` / `scripts/audit/audit-stage5-faults-report.txt`.

- Valid scales: 2,000 (9 fixtures + 1,991 seeded random, balanced per slot). Total injections: 50,902. Time: 4.36s.
- False negatives (expected code missing): 0.
- Spurious codes (new code outside expected + documented secondary codes): 0.

| Corruption                                                 | Applicable | Expected hit | Missed | Spurious |
| ---------------------------------------------------------- | ---------: | -----------: | -----: | -------: |
| missing shade key                                          |       2000 |         2000 |      0 |        0 |
| extra key                                                  |       2000 |         2000 |      0 |        0 |
| invalid HEX string                                         |       2000 |         2000 |      0 |        0 |
| wrong type for hex                                         |       2000 |         2000 |      0 |        0 |
| NaN in oklch field (random)                                |       2000 |         2000 |      0 |        0 |
| Infinity in oklch field (random)                           |       2000 |         2000 |      0 |        0 |
| NaN in oklch.l                                             |       2000 |         2000 |      0 |        0 |
| Infinity in oklch.l                                        |       2000 |         2000 |      0 |        0 |
| NaN in oklch.c                                             |       2000 |         2000 |      0 |        0 |
| Infinity in oklch.c                                        |       2000 |         2000 |      0 |        0 |
| NaN in oklch.h                                             |       2000 |         2000 |      0 |        0 |
| Infinity in oklch.h                                        |       2000 |         2000 |      0 |        0 |
| two shades swapped                                         |       2000 |         2000 |      0 |        0 |
| two shades same HEX (different case)                       |       2000 |         2000 |      0 |        0 |
| slot HEX changed by one code value                         |       2000 |         2000 |      0 |        0 |
| slot HEX lowercased                                        |       1748 |         1748 |      0 |        0 |
| shade pushed out of gamut (intended C raised)              |       2000 |         2000 |      0 |        0 |
| shade intended L equal to neighbor                         |       2000 |         2000 |      0 |        0 |
| shade intended L raised above lighter neighbor             |       2000 |         2000 |      0 |        0 |
| final HEX replaced (different L, intended oklch unchanged) |       2000 |         2000 |      0 |        0 |
| gray primary shade tinted                                  |        436 |          436 |      0 |        0 |
| shade hue rotated +10 deg in HEX only (c>=0.03)            |       1525 |         1525 |      0 |        0 |
| intended hue altered (+0.01 deg)                           |       1561 |         1561 |      0 |        0 |
| endpoint lightness moved 0.02                              |       1632 |         1632 |      0 |        0 |
| lightness step shrunk below minimum step                   |       2000 |         2000 |      0 |        0 |
| lightness step shrunk below hard floor (0.008)             |       2000 |         2000 |      0 |        0 |
| one step made much larger than the others                  |       2000 |         2000 |      0 |        0 |

## Robustness (malformed input)

- `scripts/audit/audit-stage5-robustness.ts` / `scripts/audit/audit-stage5-robustness-report.txt`: 1,000,000 seeded trials, 772,314 structurally malformed scale trials, 0 exceptions, 0 shape errors, 0 mutations, 0 nondeterministic results, 0 structural misses. Time: 28.72s.
- `tests/acceptance/validate-robustness.test.ts`: deterministic 50,000-trial subset in Vitest, same assertions, passes.

## Full 16.7M calibration

Source: `scripts/audit/audit-stage5-calibration.ts` / `scripts/audit/audit-stage5-calibration-report.txt` (16,777,216 scales, 834.48s).

- Errors: 0 (`ok=true` for all 16,777,216 scales).
- Warnings: `MIN_LIGHTNESS_STEP` 27,525; `STEP_RATIO` 29,222; `HUE_DRIFT` 1,588 (c>=0.02 gate). All other codes: 0.
- Check 7 max 0.003029 (< 0.005); Check 9 min final-HEX step 0.013557 (>= 0.008 floor); Check 10 normalized ratio max 6.176314 (> 4 warning); Check 11a intended-hue drift max 0.000000°; Check 11b final-HEX hue drift max 6.715754° with 0 samples > 5° at c>=0.03 and 1,588 at c>=0.02; Check 12 endpoint deviation max 0.001491 (shade 50) / 0.002412 (shade 950).

## Performance

Source: `scripts/audit/audit-stage5-perf.ts` / `scripts/audit/audit-stage5-perf-report.txt`.

- `validateScale` only (1,000,000 valid scales): mean 0.050647 ms, p50 0.016200 ms, p95 0.029500 ms, p99 0.039100 ms (< 0.1 ms), max 26.434700 ms, 19,744.6 ops/s.
- Full pipeline parse->analyze->slot->generate->validate (200,000 valid scales): mean 0.043561 ms, p50 0.039300 ms, p95 0.064700 ms, p99 0.082300 ms, max 31.450300 ms, 22,956.6 ops/s.

## Threshold inventory

Source: `scripts/audit/audit-stage5-inventory.ts` / `scripts/audit/audit-stage5-inventory-report.txt`.

- All validation constants have single definitions in `src/` and are referenced by `validateScale` (except `POSITION_EPSILON`, which is used by shade positioning).
- No forbidden Node/platform globals (`fs`, `process`, `Buffer`, `require`, `Date`, `Math.random`) in `validate-scale.ts` or `constants.ts`.
- Numeric-literal scan shows only constant definitions/comments and unrelated parsing/math literals; no duplicate validation-threshold literals in validation logic.

## Mutation / coverage

- Stryker (`scripts/audit/audit-stage5-stryker-report.txt`): 434 mutants, 418 killed, 0 timeout, 15 survived, 1 no-coverage, score 96.31% (96.54% covered). Survivors are equivalent/unreachable and documented in `docs/stage5-mutation-justifications.md`.
- Coverage (`pnpm test:coverage`): 100% statements/branches/functions/lines across covered files (375/375 statements, 193/193 branches, 68/68 functions, 354/354 lines).

## Gates

- `pnpm test` pass (13 files, 167 tests).
- `pnpm typecheck` pass.
- `pnpm lint` pass.
- `pnpm test:coverage` pass (100%).
