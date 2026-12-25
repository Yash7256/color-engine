# Changelog

All notable changes to `designers-room-engine` are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Changesets](https://github.com/changesets/changesets)
to generate entries on release. The package is not yet published; the
`release` GitHub workflow is present but disabled until publishing is decided.

## [Unreleased]

### Added

- Adaptive harmony generation: `generateAdaptiveHarmony` and
  `tryGenerateAdaptiveHarmony` build a deeply frozen 11-shade scale from a
  strict `#RGB`/`#RRGGBB` primary with dynamic slot positioning.
- Strict, non-throwing `parseHex` with `COLOR_ERROR_MESSAGES`.
- `ColorEngineError` with machine-readable error codes.

### Changed

- Public `primary.oklch` values are rounded (`l`/`c` to 6 decimal places,
  `h` to 4) for cross-engine reproducibility; generated HEX values are
  unchanged.
- Warnings carry `{ code, shade (null when scale-wide), message, value?,
  limit?, shades? }` with plain-language messages including the measured
  numbers.
