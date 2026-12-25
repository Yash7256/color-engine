# Stage 5 audit â€” `validateScale` (report only)

Scope: report-only verification of `src/adaptive-harmony/validate-scale.ts` across 8 items. **No file under `src/` was changed; no defects were fixed.** Added audit files live under `scripts/` and `tests/acceptance/` only. All long sweeps printed periodic progress and total elapsed time.

## PASS / FAIL table

| Item                                                      | Status                                        | Evidence                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Fault injection (17 corruptions Ã— 2,000 valid scales) | **FAIL**                                      | 32,184 injections in 2.97s; 0 spurious codes; **2 genuine false-negative classes**: NaN in oklch `h` field missed `OUT_OF_GAMUT` in 508/2000 (and `ok=true` once), HEX-only +10Â° hue rotation missed `HEX_ROUNDTRIP_DRIFT` in 506/2000 and `HUE_DRIFT` in 2000/2000. `scripts/audit/audit-stage5-faults-report.txt` |
| 2. Robustness (1,000,000 seeded malformed trials)         | **FAIL**                                      | **159,884 exceptions (15.99%)** in 42.55s; 0 shape violations, 0 input mutations, 0 nondeterministic results, 0 malformed scales missing `STRUCTURE_INVALID` (among 772,314 structurally malformed scale trials). `scripts/audit/audit-stage5-robustness-report.txt`, `tests/acceptance/validate-robustness.test.ts` |
| 3. CONTRACT                                               | **PASS**                                      | 603 cases: all 11 codes catalogued with severity, template and sample; `ok === (errors.length === 0)` 0 mismatches; deterministic order 0 mismatches; messages echoing >32 input chars: 0; codes stable strings. `scripts/audit/audit-stage5-contract-report.txt`                                                    |
| 4. Calibration (all 16,777,216 colors)                    | **PASS** (data collected; gap findings below) | 839.01s; 16,777,216/16,777,216 `ok=true`, 0 errors; warning counts `STEP_RATIO` 1,743,670, `MIN_LIGHTNESS_STEP` 23,187; full data section below. `scripts/audit/audit-stage5-calibration-report.txt`                                                                                                                 |
| 5. PERFORMANCE                                            | **PASS** (measured)                           | 1,000,000 distinct valid scales: validateScale ~55,000 ops/s batch throughput, wall 20,368.5 ops/s incl. per-call timers, p50 0.0161 ms / p95 0.0269 ms / p99 0.0349 ms; full pipeline p99 0.0717 ms. `scripts/audit/audit-stage5-perf-report.txt`                                                                   |
| 6. MUTATION TESTING (Stryker, own unit test only)         | **PASS** (measurement; 54 survivors)          | 254 mutants, 200 killed, **54 survived**, 0 timeout, 0 errors, **78.74%** mutation score in 24s; survivors listed below / in `scripts/audit/audit-stage5-stryker-survivors.txt`                                                                                                                                      |
| 7. COVERAGE & PORTABILITY                                 | **PASS**                                      | Default `vitest.config.ts` coverage includes `validate-scale.ts`: statements 103/103, branches 59/59, functions 12/12, lines 95/95 (100%); 0 matches for `fs`, `process`, `Buffer`, `require`, `Date`, `Math.random` in `validate-scale.ts` and `constants.ts`. `scripts/audit/audit-stage5-inventory-report.txt`    |
| 8. THRESHOLD INVENTORY                                    | **PASS**                                      | All 8 validation constants single-defined, no duplicates or hard-coded validation thresholds elsewhere in `src/`. `scripts/audit/audit-stage5-inventory-report.txt`                                                                                                                                                  |

## Item 1 â€” fault injection details

Seed `0x5A9E5A9E` (1520327326): 2,000 valid scales = 9 `tests/acceptance/stage4-fixtures.json` fixtures + 1,991 seeded random (every 10th draw exact gray), 181 per slot; baseline `ok=true`, 0 errors, 246 pre-existing warnings. Detection matrix (counts of **new** issues vs each scale's baseline, `baseHit` = expected code already present in baseline):

| Corruption                                                 |    n | STRUCT | ANCHOR | INTEND | HEX_LI | DUPLIC | OUT_OF | HEX_RO | NEUTRA | MIN_LI | STEP_R | HUE_DR | expHit |        anyErr |  missed | spurious | baseHit |
| ---------------------------------------------------------- | ---: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | ------------: | ------: | -------: | ------: |
| missing shade key                                          | 2000 |   2000 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| extra key                                                  | 2000 |   2000 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| invalid HEX string                                         | 2000 |   2000 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| wrong type for hex                                         | 2000 |   2000 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| NaN in oklch field                                         | 2000 |      0 |      0 |    678 |      0 |      0 |   1492 |    487 |    158 |      0 |    212 |    402 |   1492 |          1844 | **508** |        0 |       0 |
| two shades swapped                                         | 2000 |      0 |    360 |   2000 |   2000 |      0 |      0 |      0 |      0 |      0 |   1110 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| two shades same HEX (different case)                       | 2000 |      0 |    169 |      0 |   2000 |   2000 |      0 |   2000 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| slot HEX changed by one code value                         | 2000 |      0 |   2000 |      0 |      0 |      0 |      0 |     13 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| slot HEX lowercased (only hex with letters)                | 1748 |      0 |   1748 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   1748 |          1748 |       0 |        0 |       0 |
| shade pushed out of gamut (intended C raised)              | 2000 |      0 |      0 |      0 |      0 |      0 |   2000 |   2000 |    436 |      0 |    970 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| shade intended L equal to neighbor                         | 2000 |      0 |      0 |   2000 |      0 |      0 |    423 |   2000 |      0 |   2000 |   1484 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| shade intended L raised above lighter neighbor             | 2000 |      0 |      0 |   2000 |      0 |      0 |    513 |   2000 |      0 |     40 |   1529 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| final HEX replaced (different L, intended oklch unchanged) | 2000 |      0 |      0 |      0 |   1793 |     11 |      0 |   2000 |      0 |      0 |      0 |      0 |   2000 |          2000 |       0 |        0 |       0 |
| gray primary shade tinted                                  |  436 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |    436 |      0 |     71 |      0 |    436 |           436 |       0 |        0 |       0 |
| shade hue rotated +10 deg in HEX only                      | 2000 |      0 |      0 |      0 |      0 |      0 |      0 |   1494 |      0 |      0 |      0 |      0 |   1494 |          1494 | **506** |        0 |       0 |
| lightness step shrunk below minimum step                   | 2000 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |      0 |   2000 |   1661 |      0 |   2000 | 0 (warn only) |       0 |        0 |       0 |
| one step made much larger than the others                  | 2000 |      0 |      0 |      0 |   1402 |   1402 |      0 |      0 |      0 |   2000 |   1767 |      0 |   2000 |          1402 |       0 |        0 |     233 |

False-negative examples:

- `NaN in oklch field`: `#000000 slot=950` with `NaN` in shade 500 `h` produced **no issues at all** (`ok=true`); targeted check confirmed `l=NaN` â†’ `OUT_OF_GAMUT`, `c=NaN` â†’ `OUT_OF_GAMUT` + `NEUTRAL_CHROMA`, `h=NaN` â†’ no issues (short-circuited by `isAchromatic(c)` and `normalizeHue(NaN)=0`). `STRUCTURE_INVALID` never fires for non-finite oklch numbers.
- `shade hue rotated +10 deg in HEX only`: `#F4EEFF slot=50`, `#6750A4 slot=700`, etc. produced `new=[none], ok=true` for low-chroma shades where a 10Â° hue rotation changes RGB by â‰¤ 1 code value; `HUE_DRIFT` fired 0/2000 because check 11 compares intended `oklch.h`, which was left unchanged.
- `one step made much larger`: 233/2000 had no **new** `STEP_RATIO` only because the baseline already emitted `STEP_RATIO` (`baseHit=233`); those faults were still detected by `MIN_LIGHTNESS_STEP`.
- False positives (new codes outside expected + documented secondary codes): **0 / 32,184**.

## Item 2 â€” robustness details

Seed `0x20B57E55`, 1,000,000 trials (42.55s). 17 malformed kinds each for `scale`, `parsed`, `analysis`, `slot` (plus frozen/sealed/null-prototype/throwing-getter). Totals: **159,884 exceptions**, 0 shape violations, 0 input mutations, 0 nondeterministic results, 0 `STRUCTURE_INVALID` misses over 772,314 structurally malformed scale trials. Top exception groups:

- 39,401 Ã— `scale:throwing-getter` â†’ `Error: injected throwing getter`
- ~29,000 Ã— `analysis:null|undefined|non-object` â†’ `TypeError: Cannot read properties of ... (reading 'isAchromatic' | 'h')`
- ~27,000 Ã— `parsed:null|undefined|throwing-getter` â†’ `TypeError: ... (reading 'normalized')`
- ~18,000 Ã— `slot:non-shade` â†’ `TypeError: Cannot read properties of undefined (reading 'color')`

The Vitest acceptance file `tests/acceptance/validate-robustness.test.ts` runs 20,000 seeded trials with the "never throws" assertion marked `it.fails` to document the defect while keeping the suite green (5 passed, 1 expected fail).

## Item 3 â€” CONTRACT catalog

| Code                       | Severity | Message template                                                                                                                                                                                                   | Sample issue                                                                          |
| -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `STRUCTURE_INVALID`        | error    | `Scale must be an object.` / `Scale must contain exactly the 11 shade keys (50..950).` / `Shade ${shade} must have a hex string and an oklch {l,c,h}.` / `Shade ${shade} hex is invalid: ${parsedHex.error.code}.` | `Scale must contain exactly the 11 shade keys (50..950).`                             |
| `ANCHOR_NOT_EXACT`         | error    | `Slot ${slot} hex must equal the normalized primary hex.`                                                                                                                                                          | `Slot 600 hex must equal the normalized primary hex.` (`#547E4A`, slot 600)           |
| `INTENDED_LIGHTNESS_ORDER` | error    | `Intended lightness must decrease from shade ${prev.shade} to ${curr.shade}.`                                                                                                                                      | `Intended lightness must decrease from shade 700 to 800.` (`#CEFC47`, value `NaN`)    |
| `HEX_LIGHTNESS_ORDER`      | error    | `HEX-derived lightness must decrease from shade ${prev.shade} to ${curr.shade}.`                                                                                                                                   | `HEX-derived lightness must decrease from shade 200 to 300.` (`#04C84E`)              |
| `DUPLICATE_HEX`            | error    | `Duplicate hex ${key} (also used by shade ${existing}).`                                                                                                                                                           | `Duplicate hex #DAF6D3 (also used by shade 100).` (`#5DB93D`)                         |
| `OUT_OF_GAMUT`             | error    | `Intended OKLCH for shade ${entry.shade} is out of gamut.`                                                                                                                                                         | `Intended OKLCH for shade 800 is out of gamut.` (`#CEFC47`)                           |
| `HEX_ROUNDTRIP_DRIFT`      | error    | `HEX round-trip drift for shade ${entry.shade} exceeds tolerance.`                                                                                                                                                 | `HEX round-trip drift for shade 400 exceeds tolerance.` (`#5DB93D`, value `0.199440`) |
| `NEUTRAL_CHROMA`           | error    | `Achromatic scale shade ${entry.shade} must have c < ${ACHROMATIC_EPSILON}.`                                                                                                                                       | `Achromatic scale shade 400 must have c < 0.000001.` (`#808080`, value `0.05`)        |
| `MIN_LIGHTNESS_STEP`       | warning  | `Lightness step between ${prev.shade} and ${curr.shade} is below minimum.`                                                                                                                                         | `Lightness step between 50 and 100 is below minimum.` (`#E1F9C4`)                     |
| `STEP_RATIO`               | warning  | `Adjacent step distance ratio exceeds maximum.`                                                                                                                                                                    | `Adjacent step distance ratio exceeds maximum.` (`#0885F9`, value `17.462910`)        |
| `HUE_DRIFT`                | warning  | `Hue drift for shade ${entry.shade} exceeds maximum.`                                                                                                                                                              | `Hue drift for shade 700 exceeds maximum.` (`#D10AE8`, value `37.315136`)             |

All contract invariants verified on 603 cases: `ok === (errors.length === 0)`, deterministic issue order, severity bucket matches catalog, stable `^[A-Z][A-Z0-9_]*$` codes, 0 messages echoing >32 characters of any input string (long 120-char `Z` markers injected in extra keys and hex fields). Note: `DUPLICATE_HEX` echoes at most 7 HEX characters.

## Calibration data (item 4, all 16,777,216 colors; 839.01s)

### (a) Errors and warnings

- `ok=true`: 16,777,216 / 16,777,216; errors by code: **none**.
- Warnings: `STEP_RATIO` **1,743,670** scales; `MIN_LIGHTNESS_STEP` **23,187** scales.

### (b) Check 7 â€” final-HEX OKLab round-trip distance (184,549,376 shade samples)

- p50 `0.000812`, p99 `0.001863`, p99.9 `0.002210`, max `0.003029`, min `0.000000` (tolerance `HEX_ROUNDTRIP_TOLERANCE = 0.01`, 0 violations).
- Max per shade: 50 `0.001793`, 100 `0.001807`, 200 `0.001820`, 300 `0.001858`, 400 `0.001908`, 500 `0.001973`, 600 `0.002025`, 700 `0.002139`, 800 `0.002342`, 900 `0.003029`, 950 `0.003017`.
- Worst 10 cases (all â‰¤ 0.0031): `#000001 slot=950 shade=900 final=#070707 0.003029`; `#B84B50 slot=600 shade=950 final=#290005 0.003017`; `#832C53 slot=700 shade=950 final=#260113 0.003013`; `#722B3F slot=800 shade=950 final=#26020E 0.002998`; `#48102A slot=900 shade=950 final=#270212 0.002982`; `#B14A50 slot=600 shade=950 final=#280106 0.002966`; `#963D79 slot=700 shade=950 final=#25001B 0.002964`; `#65141D slot=800 shade=950 final=#290005 0.002957`; `#A03E43 slot=700 shade=950 final=#290005 0.002952`; `#D66B6F slot=500 shade=950 final=#280106 0.002951`.

### (c) Check 9 â€” per-scale minimum adjacent lightness difference from **final HEX L**

- Current check 9 uses **intended `oklch.l`**, not final HEX L (`MIN_LIGHTNESS_STEP = 0.02`).
- Distribution: p0.1 `0.018725`, p1 `0.023295`, p5 `0.025545`, p50 `0.030205`, min `0.013557`, max `0.050112`; 0 non-decreasing adjacent pairs.
- Scale counts below threshold: `<0.010`: 0; `<0.015`: 930; `<0.020`: 27,525; `<0.025`: 565,512; `<0.030`: 8,067,122.
- Slot distribution of scales below threshold:
  - `<0.015`: 100:930
  - `<0.020`: 100:23,410, 200:4,115
  - `<0.025`: 100:50,855, 200:163,416, 300:194,019, 400:136,686, 500:17,151, 600:2,851, 700:508, 800:26
  - `<0.030`: 50:34,785, 100:83,173, 200:406,949, 300:860,892, 400:1,177,255, 500:1,342,946, 600:1,601,684, 700:1,368,271, 800:841,992, 900:293,599, 950:55,576
- 10 smallest: `#E9F3ED` (slot 100, 50â†’100, `0.01355654`), `#EFF1EB` (`0.01359759`), `#E6FF77` (`0.01366539`), `#EDEFFE` (`0.01368481`), `#ECFD75` (`0.01370055`), `#DDFEB0` (`0.01373570`), `#F3EFEE` (`0.01374550`), `#F6F97B` (`0.01383365`), `#FCF774` (`0.01384492`), `#E3FCB0` (`0.01390200`) â€” all slot 100, pair 50â†’100.

### (d) Check 10 â€” NORMALIZED step (adjacent OKLab distance / anchor lightness step)

- Current check 10 uses **max/min raw adjacent OKLab distance ratio** (`STEP_RATIO_MAX = 4`), not anchor-normalized.
- Normalized per-scale max/min ratio: p50 `1.3045`, p90 `1.7295`, p95 `2.0495`, p99 `3.0335`, p99.9 `4.3845`, max `5.991181`, min `1.0000`.
- Counts above threshold: `>2`: 929,195; `>2.5`: 349,806; `>3`: 176,976; `>4`: 27,317; `>5`: 6,169.
- Pair producing MAX normalized step: 50â†’100 8,211,513; 100â†’200 961,370; 200â†’300 1,454,310; 300â†’400 1,648,145; 400â†’500 1,037,895; 500â†’600 354,586; 600â†’700 67,499; 700â†’800 180,215; 800â†’900 420,047; 900â†’950 2,441,636.
- Pair producing MIN normalized step: 50â†’100 182,530; 100â†’200 145,725; 200â†’300 742,781; 300â†’400 2,046,462; 400â†’500 2,204,001; 500â†’600 6,801,493; 600â†’700 2,185,437; 700â†’800 1,290,200; 800â†’900 457,050; 900â†’950 721,537.
- 20 worst scales (all slot 100, maxPair 50â†’100, minPair 100â†’200 â€” first normalized step ~5.9 while slot 100 keeps its own chroma and anchors to L=0.94): `#B2FF13` `5.9912` `[5.9159,0.9874,1.0002Ã—8]`, `#B2FF14` `5.9911`, `#B2FF12` `5.9911`, `#B2FF15` `5.9910`, `#B2FF11` `5.9910`, `#B2FF16` `5.9908`, `#B2FF17` `5.9904`, `#B2FF18` `5.9898`, `#B2FF19` `5.9891`, `#B2FF1A` `5.9883`, `#B2FF1B` `5.9872`, `#B2FF1C` `5.9859`, `#B2FF1D` `5.9844`, `#B1FF28` `5.9828`, `#B2FF1E` `5.9826`, `#B2FF1F` `5.9805`, `#B2FF20` `5.9782`, `#B1FF29` `5.9767`, `#B2FF21` `5.9755`, `#B2FF22` `5.9725` (full 10-step vectors in `scripts/audit/audit-stage5-calibration-report.txt`).

### (e) Check 11 â€” intended-hue drift vs final-HEX-hue drift (degrees)

- Current check 11 compares **intended `oklch.h`** with `analysis.oklch.h`, skipping slot and intended `c < HUE_CHECK_MIN_CHROMA = 0.03` (`HUE_DRIFT_MAX = 3`).
- Population `c >= 0.03`, non-slot (144,582,054 shade samples):
  - Intended-hue drift: p50/p90/p99/p99.9 = `0.000000`, exact max `0.000000Â°` (intended hues are always identical to primary hue).
  - Final-HEX-hue drift: p50 `0.186500`, p90 `0.701500`, p99 `1.630500`, p99.9 `2.483500`, exact max `4.743149Â°`.
- Final-HEX-hue drift counts above threshold by chroma gate:
  - `c >= 0.030`: `>1Â°` 6,505,368 Â· `>2Â°` 563,659 Â· `>3Â°` 40,088 Â· `>4Â°` 284 Â· `>5Â°` 0
  - `c >= 0.020`: `>1Â°` 9,893,731 Â· `>2Â°` 1,211,840 Â· `>3Â°` 136,106 Â· `>4Â°` 13,201 Â· `>5Â°` 1,588
  - `c >= 0.015`: `>1Â°` 13,115,816 Â· `>2Â°` 2,490,746 Â· `>3Â°` 446,070 Â· `>4Â°` 77,141 Â· `>5Â°` 12,568

### (f) Endpoint deviation (final HEX L vs anchor L)

- Shade 50 (slot â‰  50, n=16,718,387): `|HEX L âˆ’ 0.97|` p50 `0.000485`, p90 `0.000925`, p99 `0.001225`, p99.9 `0.001365`, max `0.001491`.
- Shade 950 (slot â‰  950, n=16,689,680): `|HEX L âˆ’ 0.18|` p50 `0.000705`, p90 `0.001545`, p99 `0.001915`, p99.9 `0.002065`, max `0.002412`.

## Item 5 â€” performance details

- `validateScale` over 1,000,000 distinct valid scales (generation excluded): batch throughput ~55,000 ops/s; wall 20,368.5 ops/s including two `performance.now()` calls per iteration; mean 0.049095 ms, p50 0.016100 ms, p95 0.026900 ms, p99 0.034900 ms, max 16.269800 ms (GC/OS jitter), 0 errors.
- Full pipeline (`parseHex` â†’ `analyzePrimary` â†’ `getShadePosition` â†’ `generateShades` â†’ `validateScale`) over 200,000 distinct valid scales: 24,666.2 ops/s, mean 0.040541 ms, p50 0.037900 ms, p95 0.051600 ms, **p99 0.071700 ms**, max 18.203700 ms, 0 errors.

## Item 6 â€” Stryker survivors (54 of 254; score 78.74%)

Command used only `tests/adaptive-harmony/validate-scale.test.ts` with `--coverageAnalysis off --concurrency 4` (no ignored mutants/exclusions). Survivor categories:

- **Message string literals (13)**: lines 129, 134, 141, 145, 160, 172, 188, 203, 214, 226, 242, 260, 282, 295 â€” unit test asserts codes/values, not message text.
- **`issue()` helper shape branches (18)**: lines 77â€“83 (`shade === undefined` / `value === undefined` combinations, `BlockStatement` empty-body mutants) â€” equivalent for current call patterns where both shade and value are always passed together or neither.
- **Gamut boundary / equivalent operators (4)**: line 67 `>= -GAMUT_EPSILON` â†’ `>` or `<= 1 + GAMUT_EPSILON` â†’ `<` / `true` â€” no test on exact float-noise boundary.
- **Structure helper and Map construction (5)**: lines 90, 98 (`isRecord`), 133 (`Object.keys` â†’ `Object.getOwnPropertyNames`), 152, 199, 269 (empty `[]` / `Map([])`).
- **Order / equality boundary operators (7)**: lines 184, 222, 256 (`<`/`<=` at equality), 275â€“276 (`positiveDistances.length > 0`, `Math.min` â†’ `Math.max`).
- **Threshold boundary `>` â†’ `>=` (3)**: lines 256 (`MIN_LIGHTNESS_STEP`), 280 (`STEP_RATIO_MAX`), 293 (`HUE_DRIFT_MAX`).
- **Check 11 chroma gate (2)**: line 289 `entry.color.oklch.c < HUE_CHECK_MIN_CHROMA` â†’ `false` or `<=` â€” no test at exact `0.03`.

Full line-by-line survivor listing: `scripts/audit/audit-stage5-stryker-survivors.txt`; raw Stryker output: `scripts/audit/audit-stage5-stryker-report.txt`.

## Item 8 â€” threshold inventory

| Constant                  | Value  | Definition                                                                                                       |
| ------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| `HEX_ROUNDTRIP_TOLERANCE` | `0.01` | `src/adaptive-harmony/constants.ts:73`                                                                           |
| `MIN_LIGHTNESS_STEP`      | `0.02` | `src/adaptive-harmony/constants.ts:74`                                                                           |
| `STEP_RATIO_MAX`          | `4`    | `src/adaptive-harmony/constants.ts:75`                                                                           |
| `HUE_DRIFT_MAX`           | `3`    | `src/adaptive-harmony/constants.ts:76`                                                                           |
| `HUE_CHECK_MIN_CHROMA`    | `0.03` | `src/adaptive-harmony/constants.ts:77`                                                                           |
| `GAMUT_EPSILON`           | `1e-6` | `src/core/color-math.ts:14`                                                                                      |
| `ACHROMATIC_EPSILON`      | `1e-6` | `src/core/color-math.ts:11`                                                                                      |
| `POSITION_EPSILON`        | `1e-9` | `src/adaptive-harmony/constants.ts:80` (used in `shade-position.ts`, 0 direct references in `validate-scale.ts`) |

Each validation constant is defined exactly once in `src/`, and no validation threshold is hard-coded elsewhere (numeric hits for `4`, `3`, `1e-6`, `1e-9` in `color-parser.ts`, `gamut-mapping.ts`, `shade-generation.ts` are unrelated math/formatting constants; `GAMUT_FIT_TOLERANCE = 1e-6` and `ROOT_BACKOFF = 1e-9` are separate purpose-specific constants sharing the same numeric value). No `fs`, `process`, `Buffer`, `require`, `Date`, or `Math.random` in `validate-scale.ts` or `constants.ts`.

## Defects and gaps

1. **Robustness (D1, item 2 FAIL):** `validateScale` has no defensive guards around companion arguments or property access and throws on 159,884/1,000,000 malformed trials (throwing getters, malformed `parsed`/`analysis`/`slot`). Its doc comment claims "Pure: never throws", which is violated.
2. **Non-finite oklch accepted (D2, item 1):** `isShadeColor` only checks `typeof === 'number'`; `NaN`/`Infinity` in `l`, `c`, `h` are not rejected as `STRUCTURE_INVALID`. `NaN` in `h` on an achromatic/low-chroma shade is completely ignored (`ok=true`, no issues): 508/2000 NaN injections missed `OUT_OF_GAMUT`.
3. **Check 11 blind to final HEX hue (D3, items 1 & 4):** intended hues are always identical to the primary hue (max intended drift `0.000000Â°`), so `HUE_DRIFT` never fires on real generated scales and never fired on 2,000 HEX-only +10Â° hue rotations. Final-HEX hue drift reaches `4.743149Â°` with 40,088 shade samples `>3Â°` at `c >= 0.03` (446,070 at `c >= 0.015`).
4. **Check 9 measures intended L, not final HEX L (D4, item 4):** 27,525 scales have a final-HEX adjacent lightness step `< 0.020` (930 `< 0.015`; minimum `0.01355654`, all slot 100 or 200), yet `MIN_LIGHTNESS_STEP` checks intended `oklch.l` and emits only 23,187 warnings over the full space.
5. **Check 10 measures raw, not anchor-normalized, step ratio (D5, item 4):** normalized max/min ratio reaches `5.991181` (p99 `3.0335`, p99.9 `4.3845`); 27,317 scales exceed `STEP_RATIO_MAX = 4` on the normalized metric, with worst cases concentrated in slot 100 (step 50â†’100 ~5.9Ã—).
6. **Mutation coverage gaps (G6, item 6):** 54 survivors (78.74%) â€” no assertions on message strings, boundary-value tests at exact thresholds, or hardening of the `issue()` helper branches.
7. **Shared numeric constants (G7, informational):** `GAMUT_FIT_TOLERANCE = 1e-6` and `ROOT_BACKOFF = 1e-9` duplicate the numeric values of validation epsilons for different purposes; not duplicated validation definitions.

### Evidence files

`scripts/audit/audit-stage5-lib.ts`, `scripts/audit/audit-stage5-faults.ts`, `scripts/audit/audit-stage5-faults-report.txt`, `scripts/audit/audit-stage5-robustness-lib.ts`, `scripts/audit/audit-stage5-robustness.ts`, `scripts/audit/audit-stage5-robustness-report.txt`, `tests/acceptance/validate-robustness.test.ts`, `scripts/audit/audit-stage5-contract.ts`, `scripts/audit/audit-stage5-contract-report.txt`, `scripts/audit/audit-stage5-calibration.ts`, `scripts/audit/audit-stage5-calibration-report.txt` (pass 1 kept as `scripts/audit/audit-stage5-calibration-report-pass1.txt`), `scripts/audit/audit-stage5-perf.ts`, `scripts/audit/audit-stage5-perf-report.txt`, `scripts/audit/audit-stage5-stryker-report.txt`, `scripts/audit/audit-stage5-stryker-survivors.txt`, `scripts/audit/audit-stage5-inventory.ts`, `scripts/audit/audit-stage5-inventory-report.txt`.
