# Stage 4 final fix session â€” model A report

Scope: `src/adaptive-harmony/chroma-adjustment.ts`, `src/adaptive-harmony/shade-generation.ts`, `src/adaptive-harmony/constants.ts` and their tests, plus `scripts/` and `docs/`. Only model A exists in `src/` (weight profile, ratio cap 1.5, gamut fit); model B code was not reintroduced.

## 1. Dark-end chroma damping

Derived shades use `C_eff = C_primary * trust(L_primary)` with `trust = smoothstep(L_primary, DARK_CHROMA_TRUST_LO, DARK_CHROMA_TRUST_HI)` and

```ts
export const DARK_CHROMA_TRUST_LO = 0.1;
export const DARK_CHROMA_TRUST_HI = 0.2;
```

frozen in `src/adaptive-harmony/constants.ts` with the full derivation in the adjacent comment. `smoothstep` uses a clamped parameter `t = min(1, max(0, (x - lo) / (hi - lo)))`, `t*t*(3-2*t)` (C1 smooth, no kink). The slot always keeps its exact input HEX and OKLCH, and lightness is not damped. No damping is applied near white.

**Choice rationale / measured effects:**

- `hi = 0.20` is the smallest upper bound meeting target (b) with zero change: `trust == 1` for all `L >= 0.20`. Differential measurement over 199,372 seeded random primaries with `L >= 0.20` (seed `0x5EEDC0DE`) against the undamped implementation gave **max OKLab delta = 0.000000** (well inside the 0.002 limit).
- `lo = 0.10` is the smallest clean lower bound that suppresses chroma noise in the `0..4` RGB neighborhood around `#000000` (max primary L there is `0.106681`; `trust <= 0.008`). Max **derived-shade** chroma delta vs `#000000` in that neighborhood dropped from ~0.034 to **0.00011235**.
- **Contract conflict with target (a):** the literal "max shade distance vs `#000000` scale `<= 0.03`" cannot be met while preserving the exact slot identity (required by the engine contract) and lightness rescale. `#040404` has `L = 0.106681`, `C = 0`, slot 950, so its 950 shade is exactly `0.106681` OKLab away from `#000000`'s 950 shade (`L = 0`, `C = 0`) by identity alone; the only larger chroma delta (`0.034404` at `#040004` shade 950) is also the preserved slot's own exact input chroma. Excluding slot shades, max distance is `0.095878`, entirely rescaled lightness with near-zero chroma. Same-slot 1-code perturbation max in `0..4` is `0.061507` (`#000000 -> #000100` at shade 950, the 1-code input lightness jump). Damping eliminates the chroma-driven instability (the actual Spike C problem) without breaking slot identity.

## 2. Deferred mutation survivors resolved

- `src/adaptive-harmony/chroma-adjustment.ts`: removed the redundant `safePrimaryC === 0` branch. `tests/adaptive-harmony/chroma-adjustment.test.ts` proves `0` and `-0` return `0` through the ordinary `safePrimaryC * ratio` arithmetic; the defensive finite/non-negative clamp is retained.
- `src/adaptive-harmony/shade-generation.ts`: restructured into two explicit loops (lighter shades, then exact slot, then darker shades), making the lightness endpoint structural instead of a `shade < slot` comparison.
- Stryker (each source file mutated with **only its own unit test file**, no ignored mutants):

| File                   | Mutants | Killed | Survived |   Score |
| ---------------------- | ------: | -----: | -------: | ------: |
| `chroma-adjustment.ts` |       7 |      7 |        0 | 100.00% |
| `shade-generation.ts`  |      36 |     36 |        0 | 100.00% |

Justification and commands: `docs/stage4-mutation-justifications.md`. Prior gamut-mapping survivors: `docs/stage4-gamut-mutation-justifications.md`.

## 3. Stability guard tests

Added to `tests/adaptive-harmony/shade-generation.test.ts` (seeded, loose thresholds):

- 20,000 random primaries, same-slot +/-1 channel steps (seed `0xC0FFEE`, ~118k same-slot perturbations): **p99 = 0.0033 <= 0.01**, **max = 0.0258 <= 0.04**.
- `#000000` 5Ã—5Ã—5 neighborhood (`0..4`): derived chroma delta `<= 0.01` (measured `0.000112`); total max `0.10668 <= 0.11` (slot lightness identity). `#FFFFFF` 5Ã—5Ã—5 neighborhood (`251..255`): total max `0.003141 <= 0.03`, chroma delta `<= 0.03`.

## 4. Full 16.7M sweep (`scripts/audit/audit-stage4-sweep.ts --step 1`)

Full output: `scripts/audit/audit-stage4-sweep-report.txt`. **FINAL: PASS**, all invariants checked, **0 failures**, **0 `CHROMA_INCREASED`**, **0 `VALIDATION_ERROR`**, **0 validation errors** (`C4: Validation errors by code: none`).

- 16,777,216 colors; worst Check 7 OKLab drift `0.003028741 <= 0.01`; Check 11 hue drift max `0.000000Â°`; all edge slots, determinism, immutability and frozen-scale checks true.
- Clip events: `87,873,326` of `167,772,160` non-slot outputs (`52.377%`). Per-shade denominators are **outputs at that shade** (`16,777,216 - slotCounts[shade]` for the cube; `31 - groupSlots[shade]` for the 31-color fixture group), not all outputs:

| Shade | Cube clip share (corrected)      | Fixture clip share (corrected) | Cube median fitted/intended | Cube min |
| ----: | -------------------------------- | ------------------------------ | --------------------------- | -------- |
|    50 | 0.487727 (8,154,013/16,718,387)  | 0.633333 (19/30)               | 0.609329                    | 0.254758 |
|   100 | 0.473564 (7,792,548/16,455,120)  | 0.612903 (19/31)               | 0.612047                    | 0.245700 |
|   200 | 0.434578 (6,780,300/15,602,038)  | 0.600000 (18/30)               | 0.656417                    | 0.269140 |
|   300 | 0.442683 (6,530,255/14,751,534)  | 0.633333 (19/30)               | 0.714915                    | 0.300704 |
|   400 | 0.424494 (6,090,058/14,346,630)  | 0.629630 (17/27)               | 0.760125                    | 0.359987 |
|   500 | 0.416939 (5,727,521/13,737,080)  | 0.684211 (13/19)               | 0.754649                    | 0.429001 |
|   600 | 0.450198 (6,101,668/13,553,291)  | 0.666667 (14/21)               | 0.727308                    | 0.398755 |
|   700 | 0.512023 (7,249,278/14,158,113)  | 0.620690 (18/29)               | 0.746544                    | 0.330061 |
|   800 | 0.608792 (9,374,106/15,397,886)  | 0.645161 (20/31)               | 0.731028                    | 0.254498 |
|   900 | 0.701350 (11,475,766/16,362,401) | 0.709677 (22/31)               | 0.694636                    | 0.178940 |
|   950 | 0.754827 (12,597,813/16,689,680) | 0.774194 (24/31)               | 0.645022                    | 0.123999 |

## 5. Spike C metrics â€” final model A

`pnpm exec tsx scripts/chroma-model-stability.ts` â†’ `scripts/chroma-model-stability-report.txt` (seed `0x5EEDC0DE`, 50,000 random primaries + fixtures, R/G/B +/-1):

| Metric                                      | Model A                                   |
| ------------------------------------------- | ----------------------------------------- |
| random same-slot count                      | 295,241                                   |
| random same-slot p50 / p95 / p99 / max      | 0.001651 / 0.002985 / 0.003271 / 0.025656 |
| random slot-changed count                   | 3,591                                     |
| random slot-changed p50 / p95 / p99 / max   | 0.080400 / 0.102510 / 0.107183 / 0.115596 |
| fixtures same-slot count                    | 247                                       |
| fixtures same-slot p50 / p95 / p99 / max    | 0.001744 / 0.003168 / 0.036958 / 0.061507 |
| fixtures slot-changed count                 | 7                                         |
| fixtures slot-changed p50 / p95 / p99 / max | 0.079882 / 0.084009 / 0.084009 / 0.084009 |

Neighborhood around `#000000` (125 colors): max mean chroma `0.000000`, max distance vs `#000000` `0.106681` at `#040404` (lightness identity of the slot; previously chroma-driven instability reached ~0.274). Neighborhood around `#FFFFFF` (125 colors): max mean chroma `0.007639`, max distance `0.009400`.

## 6. Per-scale timing

`scripts/audit/audit-stage4-timing.ts` â†’ `scripts/audit/audit-stage4-timing-report.txt` (seeded 20,000 random primaries, warmup 2,000):

- `generateShades`: p50 `0.0222 ms`, p95 `0.0380 ms`, **p99 `0.0630 ms` (< 0.5 ms)**, max `0.5207 ms`.
- `validateScale`: p50 `0.0177 ms`, p95 `0.0367 ms`, p99 `0.0534 ms`, max `2.1187 ms` (single cold outlier).

Full-sweep sampled quantiles (n = 262,144): `generateShades` p99 `0.05 ms`, `validateScale` p99 `0.03 ms`.

## 7. Stage 5 survey

`pnpm exec tsx scripts/scale-survey.ts` â†’ `scripts/stage5-survey-report.txt`, summarized in `docs/stage5-candidates-survey.md`:

- 140,608 colors; **errors: none (0)**; warnings: `MIN_LIGHTNESS_STEP` **228**, `STEP_RATIO` **14,625** (total 14,853).
- Check 7 max `0.002903 <= 0.01`; Check 11 hue drift max `0.000000Â°`.

## 8. Generated scales and `#6750A4` target comparison

Full HEX/L/C/h printout for `#6750A4`, `#7D8C82`, `#F0F7F2`, `#0E1310`, `#000100`, `#FFFEFF`: `scripts/final-scales-report.txt` (`scripts/report-final-scales.ts`).

`#6750A4` (slot 700, `L=0.495521`, `C=0.130457`, `h=293.709`): all 10 target **L** values pass within `<= 0.002` (max error `0.000565`). The hand-computed **chroma** targets match model A's _intended_ (pre-gamut-fit) chroma within `<= 0.00046` at every shade (max error `0.000460 <= 0.005`). Final output chroma at shades 50â€“300 is lower (`0.015602` vs `0.021`, `0.031079` vs `0.043`, `0.057710` vs `0.071`, `0.091097` vs `0.099`) precisely because of the required sRGB gamut fit; all other shades match within `0.000441`.

## 9. Preview and gates

- `scripts/preview.html`: regenerated with model A only, 40 colors Ã— 11 labeled swatches, light/dark toggle (old `scripts/preview-compare.html` removed; not opened).
- Gates: `pnpm test` (12 files, 157 tests passed), `pnpm typecheck` (clean), `pnpm lint` (clean), `pnpm test:coverage` (100% statements/branches/functions/lines on all 11 covered files: 330/330, 157/157, 60/60, 310/310).
