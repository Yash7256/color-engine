# Stage 5 candidate survey — final model A

Rerun of `pnpm exec tsx scripts/scale-survey.ts` on the final model A (weight profile + ratio cap 1.5 + dark-chroma trust `[0.10, 0.20]` + sRGB gamut fit). Full output: `scripts/stage5-survey-report.txt`.

## Error and warning counts

Surveyed **140,608** colors (every 5th RGB channel across the full cube).

- Validation **errors: 0** (none).
- Validation **warnings: 14,853** total:
  - `MIN_LIGHTNESS_STEP`: **228**
  - `STEP_RATIO`: **14,625**
- Check 7 (HEX round-trip OKLab distance, `HEX_ROUNDTRIP_TOLERANCE = 0.01`): **0** above 0.005/0.010/0.015/0.020; max **0.002903** at `#C35A5F` slot 600 shade 950.
- Check 11 hue drift (for `c >= 0.03`, non-achromatic): max **0.000000°** (n = 1,214,426).

For comparison, the Stage 2 report recorded `MIN_LIGHTNESS_STEP` 205 and `STEP_RATIO` 14,173 on the same 140,608-color grid; the small increase is caused by the dark-end chroma damping changing rescaled lightness/chroma for primaries with `L < 0.20`, not by any new validation error. No Stage 5 threshold was changed.

## Generated 11-step HEX scales (final model A)

| Shade | `#7D8C82` (slot 600) | `#F0F7F2` (slot 50) | `#0E1310` (slot 950) |
| ----: | -------------------- | ------------------- | -------------------- |
|    50 | `#F3F6F4`            | `#F0F7F2`           | `#F4F6F4`            |
|   100 | `#E9EEEA`            | `#E4EEE7`           | `#E8ECEA`            |
|   200 | `#D8E0DB`            | `#D3DED6`           | `#D6DDD8`            |
|   300 | `#C5D0C8`            | `#C0CAC3`           | `#C1CAC4`            |
|   400 | `#ACBAB1`            | `#A7B1AA`           | `#A7B1AB`            |
|   500 | `#95A49A`            | `#8E9891`           | `#8F9892`            |
|   600 | `#7D8C82`            | `#747D76`           | `#747D77`            |
|   700 | `#5E6B62`            | `#57605A`           | `#58605B`            |
|   800 | `#3E4841`            | `#3A423C`           | `#3A423D`            |
|   900 | `#202823`            | `#1E2621`           | `#1F2622`            |
|   950 | `#0E1310`            | `#0C140F`           | `#0E1310`            |
