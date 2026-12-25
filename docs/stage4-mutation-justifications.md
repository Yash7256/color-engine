# Stage 4 mutation testing — chroma adjustment & shade generation

Both remaining Stage 4 source files were mutated with Stryker using **only their own unit test file**, with no ignored mutants and no exclusions.

## `src/adaptive-harmony/chroma-adjustment.ts`

```text
pnpm exec stryker run \
  --mutate src/adaptive-harmony/chroma-adjustment.ts \
  --plugins '@stryker-mutator/vitest-runner' \
  --testRunner vitest \
  --testFiles tests/adaptive-harmony/chroma-adjustment.test.ts \
  --reporters clear-text \
  --coverageAnalysis off \
  --concurrency 4 \
  --dryRunTimeoutMinutes 10 \
  --timeoutMS 300000 \
  --logLevel info \
  --cleanTempDir always
```

Result: **7 mutants, 7 killed, 0 survived, 100.00% mutation score**.

The previously redundant `safePrimaryC === 0` early-return branch was removed. `tests/adaptive-harmony/chroma-adjustment.test.ts` (`keeps zero chroma at zero (arithmetic path, no special branch needed)`) proves that both `0` and `-0` yield `0` through the ordinary `safePrimaryC * ratio` arithmetic, so no equivalent surviving mutant remains.

## `src/adaptive-harmony/shade-generation.ts`

```text
pnpm exec stryker run \
  --mutate src/adaptive-harmony/shade-generation.ts \
  --plugins '@stryker-mutator/vitest-runner' \
  --testRunner vitest \
  --testFiles tests/adaptive-harmony/shade-generation.test.ts \
  --reporters clear-text \
  --coverageAnalysis off \
  --concurrency 4 \
  --dryRunTimeoutMinutes 10 \
  --timeoutMS 300000 \
  --logLevel info \
  --cleanTempDir always
```

Result: **36 mutants, 36 killed, 0 survived, 100.00% mutation score**.

Two structural changes made the direction and the dark-end trust testable without equivalent survivors:

1. `generateShades` uses two explicit loops (lighter shades `shade >= slot` break, then the exact slot, then darker shades `shade <= slot` continue), so the lightness-endpoint selection is structural rather than an equivalent `shade < slot` comparison.
2. `smoothstep` uses a clamped parameter `t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))` and returns `t * t * (3 - 2 * t)`. The boundary conditional version produced five equivalent/weakly-distinguishable mutants at the exact endpoints; the clamped form removes those conditionals. `uses the exact C1 smoothstep trust value for mid-dark primaries` checks `#090C0A` (L ≈ 0.15001, t ≈ 0.5001, low enough chroma to avoid gamut clipping) against the full smoothstep formula, killing every arithmetic mutation of the C1 polynomial.

## Prior Stage 4 survivor documentation

Gamut-mapping mutation survivors (7 equivalent boundary mutants in `src/core/gamut-mapping.ts`) are documented in `docs/stage4-gamut-mutation-justifications.md`.
