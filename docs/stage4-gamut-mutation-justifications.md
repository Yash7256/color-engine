# Stage 4 gamut mutation survivors

`src/core/gamut-mapping.ts` was mutated with only `tests/core/gamut-mapping.test.ts`:

```text
pnpm exec stryker run \
  --mutate src/core/gamut-mapping.ts \
  --plugins '@stryker-mutator/vitest-runner' \
  --testRunner vitest \
  --testFiles tests/core/gamut-mapping.test.ts \
  --reporters clear-text \
  --coverageAnalysis off \
  --concurrency 4 \
  --dryRunTimeoutMinutes 10 \
  --timeoutMS 300000 \
  --logLevel info \
  --cleanTempDir always
```

To keep 163 mutants practical, the seeded property test used `STAGE4_GAMUT_PROPERTY_ITERATIONS=50000` during this Stryker run only; `pnpm test` and `pnpm test:coverage` still run the full 1,000,000 inputs.

Result: **163 mutants**, **154 killed**, **2 timeout** (counted killed), **7 survived**, **95.71% mutation score**. Each survivor is documented below. No mutant was ignored without justification.

|   # | Mutant                                                                                            | Why it is equivalent                                                                                                                                                                                                                                                                            |
| --: | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `src/core/gamut-mapping.ts:55:48` — `root > 0` → `root >= 0`                                      | The only values affected are `0` and `-0`. `0` is already the first element of `points`, so this adds either a duplicate boundary or a reversed zero-width interval. Both endpoints have the same sign, so no additional bisection or candidate is produced.                                    |
|   2 | `src/core/gamut-mapping.ts:55:60` — `root < MAX_CHROMA_CAP` → `root <= MAX_CHROMA_CAP`            | The only affected value is exactly `0.5`, which is already the final element of `points`. It creates a duplicate zero-width interval and cannot change a sign-change decision.                                                                                                                  |
|   3 | `src/core/gamut-mapping.ts:62:10` — bisection `< 0` → `<= 0`                                      | Differs only when the midpoint evaluates to exactly `0`. That is a boundary-touch split point, not an exit; both classifications converge to the same root from the same enclosing interval.                                                                                                    |
|   4 | `src/core/gamut-mapping.ts:113:29` — `lowValue < 0` → `lowValue <= 0`                             | Differs only when a split point evaluates to exactly `0`. Split points are either `0`, `0.5`, or derivative roots. At `0` and `0.5` the first-exit check is governed by the adjacent interval; at a derivative root an exact boundary value is a tangent touch, so no gamut exit is introduced. |
|   5 | `src/core/gamut-mapping.ts:114:30` — `highValue < 0` → `highValue <= 0`                           | Same exact-zero split-point argument as #4.                                                                                                                                                                                                                                                     |
|   6 | `src/core/gamut-mapping.ts:118:50` — `root + EXIT_PROBE` → `root - EXIT_PROBE`                    | `EXIT_PROBE` only decides whether a cubic root is below the achromatic snap threshold. The two probes differ only for roots within `1e-12` of `ACHROMATIC_EPSILON`; no valid `(l,h)` in the differential search produced such a root.                                                           |
|   7 | `src/core/gamut-mapping.ts:123:13` — `after < ACHROMATIC_EPSILON` → `after <= ACHROMATIC_EPSILON` | Differs only if `after` is bit-identical to `1e-6`. The differential search found no such input.                                                                                                                                                                                                |

## Differential evidence

A differential probe compared the original algorithm with each survivor over:

- `L = 0.001..0.999` step `0.001` and integer `h = 0..359` (359,640 cases),
- 200,000 additional pseudo-random `(L,h)` pairs,
- 2,000,000 near-white `L` values across six representative hues (`h = 0, 18, 90, 180, 264, 328`),
- plus focused `1e-10` and `1e-11` scans around the achromatic-threshold transition.

No surviving mutant produced a different `maxChromaAt` output.
