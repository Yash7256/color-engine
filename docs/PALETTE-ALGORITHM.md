# Palette algorithm reference

`generateAdaptivePalette` builds a primary scale with the existing adaptive
harmony engine, derives a secondary (analogous) base colour by rotating the
primary hue, and builds the secondary's 11 shades by calling the same engine
again. Values are initial and were calibrated in S1.0.

## Secondary derivation, step by step

Given the primary's OKLCH coordinates (`l`, `c`, `h`), its achromatic flag,
the rotation `angle`, and the `direction`:

1. Clamp the primary lightness used for saturation measurement to
   `REF_LIGHTNESS_MIN`–`REF_LIGHTNESS_MAX`, giving `lRef`. Measuring at a
   clamped lightness keeps the saturation estimate meaningful for very
   light or very dark primaries.
2. Measure the primary's relative saturation
   `sP = c / maxChromaAt(lRef, h)` (capped at 1), or 0 for achromatic
   primaries — how strong the colour is compared with the strongest colour
   the sRGB gamut can show at that lightness and hue.
3. If the primary is achromatic or `sP` is below `ACHROMATIC_REL_SAT`, the
   secondary mirrors the primary: its base HEX is the primary's own HEX and
   there is no intended colour.
4. Rotate the hue by the angle in the chosen direction (`'cw'` increases
   the hue angle, `'ccw'` decreases it), giving the intended secondary hue.
5. Clamp the primary lightness to `SECONDARY_LIGHTNESS_MIN`–
   `SECONDARY_LIGHTNESS_MAX` for the secondary, so very light or very dark
   primaries still produce a usable secondary.
6. Scale the relative saturation by `SECONDARY_SAT_FACTOR` and clamp the
   result to `SAT_MIN`–`SAT_MAX`, so the secondary is slightly softer than
   the primary but never washed out or clipped at the gamut edge.
7. Convert that relative saturation back to chroma at the secondary's
   lightness and hue using `maxChromaAt`.
8. Convert the intended OKLCH colour to an uppercase `#RRGGBB` HEX — the
   secondary base colour.
9. Return the base HEX, the primary's relative saturation, and the intended
   OKLCH colour (or the mirrored marker for achromatic primaries).

The palette assembly then builds both scales through
`generateAdaptiveHarmony`, runs the palette checks below, records the
derivation (`harmony: 'analogous'`), and deep-freezes the result.

## Constants

Values are initial and were calibrated in S1.0.

| Constant                  | Value     | Meaning                                                                 |
| ------------------------- | --------- | ----------------------------------------------------------------------- |
| `ANALOGOUS_ANGLE_DEFAULT` | `30`      | Default hue rotation in degrees.                                        |
| `ANALOGOUS_ANGLE_MIN`     | `15`      | Smallest allowed rotation.                                              |
| `ANALOGOUS_ANGLE_MAX`     | `60`      | Largest allowed rotation.                                               |
| `DEFAULT_DIRECTION`       | `'cw'`    | Default rotation direction (hue increases).                             |
| `REF_LIGHTNESS_MIN`       | `0.35`    | Lower clamp for the lightness used to measure saturation.               |
| `REF_LIGHTNESS_MAX`       | `0.80`    | Upper clamp for the lightness used to measure saturation.               |
| `SECONDARY_LIGHTNESS_MIN` | `0.45`    | Smallest lightness a secondary may have.                                |
| `SECONDARY_LIGHTNESS_MAX` | `0.75`    | Largest lightness a secondary may have.                                 |
| `SECONDARY_SAT_FACTOR`    | `0.9`     | The secondary keeps 90% of the primary's relative saturation.           |
| `SAT_MIN`                 | `0.10`    | Smallest relative saturation a secondary may have.                      |
| `SAT_MAX`                 | `0.92`    | Largest relative saturation a secondary may have.                       |
| `ACHROMATIC_REL_SAT`      | `0.02`    | Below this relative saturation the primary is treated as having no hue. |
| `MIN_ROLE_DISTANCE`       | `0.04`    | Minimum OKLab distance between the two base colours.                    |
| `HUE_TOLERANCE_MIN_DEG`   | `2`       | Minimum allowed hue drift after HEX rounding, in degrees.               |
| `HUE_TOLERANCE_CHROMA_K`  | `0.25`    | Drift tolerance grows as `0.25 / chroma` for low-chroma secondaries.    |
| `MAX_CLIP_RATIO`          | `0.85`    | Minimum acceptable final-to-intended chroma ratio after gamut fitting.  |
| `PALETTE_VERSION`         | `'1.0.0'` | Version of the palette derivation in `metadata.paletteVersion`.         |

## Edge cases

| Case                                           | Behaviour                                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Achromatic primary (white/black/gray)          | Secondary mirrors the primary; one `PRIMARY_ACHROMATIC` warning.                                            |
| Near-gray primary (relative saturation < 0.02) | Also mirrors, for the same reason.                                                                          |
| Very light or dark chromatic primary           | Saturation is measured at the clamped reference lightness; the secondary lightness is clamped to 0.45–0.75. |
| Low-saturation chromatic primary               | Secondary saturation is raised to `SAT_MIN` so it stays visible.                                            |
| Secondary base too close to primary            | `ROLES_TOO_CLOSE` warning (OKLab distance below 0.04).                                                      |
| HEX rounding shifts the secondary hue          | `SECONDARY_HUE_DRIFT` warning when the shift exceeds the tolerance.                                         |
| Gamut fitting cuts secondary chroma            | `SECONDARY_CLIPPED` warning when less than 85% of the intended chroma survives.                             |
| Impossible secondary scale                     | The underlying engine error (for example `SCALE_VALIDATION_FAILED`) propagates unchanged.                   |
