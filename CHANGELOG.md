# Changelog

All notable changes to `adaptive-harmony` are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Changesets](https://github.com/changesets/changesets)
to generate entries on release.

## [Unreleased]

## [1.1.0] - 2026-12-26

Package version 1.1.0 uses algorithm version 2.0.0 and palette version 1.0.0.

### Added

- Analogous secondary colour palette: `generateAdaptivePalette` and
  `tryGenerateAdaptivePalette`, also exported from the
  `adaptive-harmony/palette` subpath, with palette types
  (`AdaptivePalette`, `PaletteRole`, `PaletteOptions`, `SecondaryOptions`,
  `SecondaryDerivation`, `PaletteIssue`, `PaletteIssueCode`,
  `PaletteDirection`).

## [1.0.0] - 2026-12-25

Package version 1.0.0 uses algorithm version 2.0.0.

### Added

- Adaptive harmony generation: `generateAdaptiveHarmony` and
  `tryGenerateAdaptiveHarmony` build a deeply frozen 11-shade scale from a
  strict `#RGB`/`#RRGGBB` primary with dynamic slot positioning.
- An optional `slot` option that pins the primary to a requested shade.
- Strict, non-throwing `parseHex` with `COLOR_ERROR_MESSAGES`.
- `ColorEngineError` with machine-readable error codes.

### Changed

- Darker shades of yellow colors are now warmer (algorithm version 2.0.0).
- Public `primary.oklch` values are rounded (`l`/`c` to 6 decimal places,
  `h` to 4) for cross-engine reproducibility; generated HEX values are
  unchanged.
- Warnings carry `{ code, shade (null when scale-wide), message, value?,
  limit?, shades? }` with plain-language messages including the measured
  numbers.
