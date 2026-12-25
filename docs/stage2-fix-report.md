# Stage 2 fix report

Date: 2026-12-19

## Result

Stage 2 fixes are complete. All requested reruns pass. The only runtime changes are the neutral-color policy, the domain-safe `oklchToHex` contract, `Math.cbrt`, the fresh/readonly `analyzePrimary` input handling, and the mechanical Stage 4/5 follow-through required by that policy. The public entry point (`src/index.ts`) is unchanged; low-level conversion primitives, including the test-only `clampToSrgbChannel` export from `src/core/color-conversion.ts`, remain unexported there. All other Stage 5 thresholds, including `HEX_ROUNDTRIP_TOLERANCE = 0.01`, are unchanged.

## Implementation summary

- `ACHROMATIC_EPSILON = 1e-6`; `isAchromatic(c) = c < ACHROMATIC_EPSILON`.
- Measured neutral gap over all 16,777,216 sRGB colors: max gray chroma `3.7274e-8`, min non-gray chroma `1.0591e-3`.
- Hue is `0` only for achromatic chroma; chromatic colors retain their true normalized hue in `[0, 360)`. Chroma is never overwritten with zero.
- `oklchToHex` throws a descriptive `RangeError` for non-finite `l`/`c`/`h`, negative `c`, `l` outside `[0, 1]` beyond `GAMUT_EPSILON`, and linear sRGB outside gamut beyond `GAMUT_EPSILON`. Finite hue is normalized; only epsilon noise is clamped; every successful return matches `/^#[0-9A-F]{6}$/`.
- Custom cube root replaced with `Math.cbrt`.
- `analyzePrimary` accepts a readonly parsed-hex view and returns a fresh `rgb` copy.
- Stage 4 `adjustChroma`/`shade-generation` and Stage 5 check 8 use the achromatic flag name/policy.
- Coverage config includes `src/**/*.ts` except barrel `index.ts` and `*types.ts`, at 100% for all four metrics.

## Standard verification

| Command              | Result                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `pnpm test`          | PASS â€” 11 files, 138 tests                                                                             |
| `pnpm typecheck`     | PASS â€” `tsc --noEmit`                                                                                  |
| `pnpm lint`          | PASS â€” `eslint .`                                                                                      |
| `pnpm test:coverage` | PASS â€” 11/11 files fully covered; statements 296/296, branches 168/168, functions 51/51, lines 287/287 |

## Mutation testing

| File                                      |   Score | Mutants | Killed | Survived | Ignored |
| ----------------------------------------- | ------: | ------: | -----: | -------: | ------: |
| `src/core/color-math.ts`                  | 100.00% |      41 |     39 |        0 |       2 |
| `src/core/color-conversion.ts`            | 100.00% |     215 |    201 |        0 |      14 |
| `src/adaptive-harmony/analyze-primary.ts` | 100.00% |       3 |      3 |        0 |       0 |

Baseline scores were 91.67%, 93.21%, and 83.33% respectively.

Every ignored mutant is equivalent under its source precondition:

| Location                  | Mutants                                                                            | Reason                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `color-math.ts:44`        | `EqualityOperator`: `normalized <= 0`, `normalized >= 0`                           | Zero was returned by the preceding branch, so `<` and `<=` are equivalent for every remaining value.                     |
| `color-conversion.ts:61`  | `EqualityOperator`: `channel <= 0`, `channel >= 0`                                 | At `channel === 0` both branches return `0`.                                                                             |
| `color-conversion.ts:77`  | `EqualityOperator`: `channel <= 0`, `channel >= 0`, `channel >= 1`, `channel <= 1` | At `0` and `1` both comparison variants return the same clamped value.                                                   |
| `color-conversion.ts:196` | 3 Ã— `ConditionalExpression` and 5 Ã— `EqualityOperator` on the fast-path ternary  | The fast path and its copy differ only when `l` is already clamped; validation above makes all eight mutants equivalent. |

Stryker was run with only the matching test file for each source file, with coverage analysis off, so the scores isolate the intended tests.

## Exhaustive Stage 2 audit

`pnpm exec tsx scripts/audit/audit-stage2-roundtrip.ts`:

- 16,777,216 colors swept in 15,082.0 ms.
- Round-trip mismatches: **0** (baseline: 41,501).
- Achromatic results: 256 (all exact grays); no non-gray color has `c < 1e-6`.
- Max gray chroma `0.000000037274` at `#FFFFFF`; min non-gray chroma `0.001059080315` at `#FEFFFF`.
- `c < 0.01`: 41,757 total / 41,501 non-gray; `c < 0.02`: 165,020.
- Hue range over all colors `0.000000..359.999982`, `NaN=0`.
- Hue continuity: across all 12 `L`/`h` survey lines, `hueDiscardedAboveEpsilon = 0`. Residual circular hue errors are 8-bit quantization effects at very small chroma (max `72.8659Â°` for `L=0.8, h=270`).
- Published references: 8/8 PASS.
- Culori comparison: 200,256 colors, 0 missing; max `|dL| 6.560e-9`, max `|dC| 3.7274e-8`, max circular hue diff `0.000193491Â°`.

## Performance

Audit item 9, 1,000,000 operations, compared with the Stage 2 audit baseline:

| Operation        | Baseline ops/s | Final ops/s |          Change |
| ---------------- | -------------: | ----------: | --------------: |
| `hexToOklch`     |      1,627,194 |   2,039,737 | +25.4% (faster) |
| `oklchToHex`     |      3,904,780 |   3,281,367 |        âˆ’16.0% |
| `analyzePrimary` |      4,121,483 |   4,241,938 |  +2.9% (faster) |

The largest regression is 16.0%, within the 20% budget. The dedicated interleaved benchmark in `scripts/audit/audit-stage2-perf.ts` also showed the fixed `oklchToHex` path at roughly 10â€“18% below baseline when the host was not loaded by the pre-existing backend/frontend dev servers; later host load made absolute timings noisy, so the audit rerun above is the reported measurement.

## Stage 5 survey

`pnpm exec tsx scripts/scale-survey.ts`:

- Surveyed 140,608 colors; errors: none.
- Warnings unchanged: `MIN_LIGHTNESS_STEP` 205, `STEP_RATIO` 14,173.
- Check 7 with `HEX_ROUNDTRIP_TOLERANCE=0.01`: 0 above tolerance; maximum distance `0.002903`.
- Check 11 hue drift: max `0.000000Â°`.

Generated 11-step HEX scales:

| Shade | `#7D8C82` | `#F0F7F2` | `#0E1310` |
| ----: | --------- | --------- | --------- |
|    50 | `#F3F6F4` | `#F0F7F2` | `#F3F6F4` |
|   100 | `#E6EBE8` | `#E4EEE7` | `#E8ECEA` |
|   200 | `#D1D9D4` | `#D3DED6` | `#D6DDD8` |
|   300 | `#B9C4BC` | `#C0CAC3` | `#C0CAC4` |
|   400 | `#9AA89F` | `#A7B1AA` | `#A6B1AA` |
|   500 | `#7D8C82` | `#8E9891` | `#8E9892` |
|   600 | `#65746A` | `#747D76` | `#737D77` |
|   700 | `#4D5A51` | `#57605A` | `#57605B` |
|   800 | `#343E37` | `#3A423C` | `#39423D` |
|   900 | `#1D241F` | `#1E2621` | `#1F2622` |
|   950 | `#0E1310` | `#0C140F` | `#0E1310` |

## Evidence logs

- Full audit: `C:\Users\Friday\AppData\Local\Temp\final2-stage2-audit-utf8.txt`
- Full survey: `C:\Users\Friday\AppData\Local\Temp\final2-stage5-survey-utf8.txt`
- Stryker conversion: `C:\Users\Friday\AppData\Local\Temp\final-stryker-conversion4.txt`
- Stryker math: `C:\Users\Friday\AppData\Local\Temp\final2-stryker-math.txt`
- Stryker analyze-primary: `C:\Users\Friday\AppData\Local\Temp\final2-stryker-analyze.txt`
