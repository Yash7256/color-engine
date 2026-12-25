# Stage 5 mutation justifications (`validate-scale.ts`)

Stryker command:

```sh
pnpm exec stryker run --mutate src/adaptive-harmony/validate-scale.ts --plugins '@stryker-mutator/vitest-runner' --testRunner vitest --testFiles tests/adaptive-harmony/validate-scale.test.ts --reporters clear-text --coverageAnalysis off --concurrency 4 --dryRunTimeoutMinutes 10 --timeoutMS 300000 --logLevel info --cleanTempDir always
```

## Final result

- 434 mutants: 418 killed, 0 timeout, 15 survived, 1 no-coverage, 0 errors.
- Mutation score: 96.31% (96.54% covered). Full output: `scripts/audit/audit-stage5-stryker-report.txt`.

All 16 remaining mutants are equivalent or unreachable under the shipped constants / 8-bit sRGB input domain. None are suppressed in source; they are documented below.

## Equivalent / unreachable survivors

### 1. Defensive anchor-step guard (4 mutants: 1 no-coverage, 3 survived)

`src/adaptive-harmony/validate-scale.ts:362`: `if (anchorStep <= 0) { continue; }`
Mutants: `BlockStatement {}` (no-coverage), `ConditionalExpression false`, `EqualityOperator < 0`.

`ANCHOR_LIGHTNESS` is strictly decreasing across `SHADES` (`0.97 -> 0.94 -> ... -> 0.18`), so `anchorStep` is always strictly positive for every pair of adjacent shades. The guard exists only as a division-by-zero defense if anchor constants are edited; no possible input to `validateScale` can reach it.

### 2. Gamut epsilon lower-bound equality (1 mutant)

`src/adaptive-harmony/validate-scale.ts:74`: `channel >= -GAMUT_EPSILON` -> `channel > -GAMUT_EPSILON`.

This changes behavior only when a linearized RGB channel of an intended OKLCH color is exactly `-0.000001`. `isInGamutForValidation` intentionally uses the same inclusive epsilon as `isInGamut` in `gamut-mapping.ts`; the exact equality point is not produced by the deterministic boundary fixtures (upper inclusive boundary `1 + GAMUT_EPSILON` is tested exactly and kills its corresponding mutant).

### 3. Redundant `typeof` narrowing guards (3 mutants)

`src/adaptive-harmony/validate-scale.ts:110`, `:113` (`typeof c === 'number'`, `typeof h === 'number'`) and `:142` (`typeof component === 'number'`).

Removing these is unobservable because the subsequent checks reject non-number values: `'x' >= 0` is false, `Number.isInteger('0.5')` is false, and non-numeric c/h are rejected by finite/range comparisons. Explicit `typeof` checks are retained for type narrowing and defense-in-depth. Note that the analogous `typeof l` and `typeof hex` and `typeof normalized` mutants were killed by numeric-string / object-with-`toString` tests.

### 4. Strict-threshold equality mutants (6 mutants)

`src/adaptive-harmony/validate-scale.ts:329` (`step <= MIN_LIGHTNESS_STEP_ERROR`), `:339` (`step <= MIN_LIGHTNESS_STEP`), `:370` (`ratio >= STEP_RATIO_MAX`), `:408` (`drift >= HUE_DRIFT_MAX`), `:424`, `:438` (`deviation >= ENDPOINT_TOLERANCE`).

These mutants differ only at exact equality between the measured value and the threshold. Measurements come from discretized 8-bit sRGB/OKLab calculations, and exhaustive probes over the sRGB space found no exact equality for the step (`0.008`, `0.02`) or endpoint-luminance (`0.17`, `0.19`, `0.96`, `0.98`) thresholds; IEEE-754 rounding also makes `|0.97 ± 0.01 - 0.97|` equal to `0.010000000000000009`. The exact-boundary tests therefore use the nearest bracketing values, verifying just below / just above each threshold. The strict `<`/`>` comparisons are kept exactly as specified.

### 5. Empty/NaN-ratio array guards (2 mutants)

`src/adaptive-harmony/validate-scale.ts:354` (`normalizedSteps` initializer containing a string) and `:368` (`positiveSteps.length > 0` -> `true` / `>= 0`).

With the shipped constants the loop always pushes finite numbers, so the initializer string is either overwritten/filtered out or produces `NaN` ratio (`Math.max([]) = -Infinity`, `Math.min([]) = Infinity`), which never exceeds `STEP_RATIO_MAX`. Dropping the `positiveSteps.length > 0` guard has no observable effect for the same empty-array reason. The guard remains as explicit division-by-zero protection.

## Notes

- No source behavior was weakened to chase equivalent mutants. The defensive guard, typeof checks, and strict comparisons were kept.
- Targeted tests added during mutation hardening: exact structure-failure messages (including `previewOf` sanitization and 32-char cap), exact structural boundary `l = 0` / `l = 1`, function-typed objects with valid fields, numeric-string oklch fields, hex objects with `toString`, parsed-normalized regex anchors (`00#6750A4`, `#6750A400`), and zero-distance adjacent steps in Check 10.
