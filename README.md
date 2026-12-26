# Color-Engine

A dependency-free, strict TypeScript color engine that builds an 11-shade adaptive
harmony scale from a single strict HEX primary color. Pure, deterministic, and
browser-safe (no Node builtins in the bundle).

## Install

```sh
pnpm add adaptive-harmony
# or: npm install adaptive-harmony
# or: yarn add adaptive-harmony
```

Requires Node.js 22 or newer for the package tooling; the bundled ESM/CJS output
has no runtime dependencies and works in browsers. The package is currently marked
`private: true` until publishing is decided.

## Supported environments

- **Node.js >= 22** (`engines.node`). Verified against the
  [Node.js release schedule](https://nodejs.org/en/about/releases/): Node 20 is
  end-of-life, while 22, 24, and 26 are LTS lines — CI tests all three.
- **Modern evergreen browsers** (current Chrome, Edge, Firefox, and Safari).
  The bundle uses no Node builtins and was verified headlessly in Chromium,
  Firefox, and WebKit (`pnpm test:engines`).
- **TypeScript** consumers via NodeNext and Bundler module resolution; both the
  ESM (`dist/index.js` / `dist/index.d.ts`) and CJS (`dist/index.cjs` /
  `dist/index.d.cts`) entry points are published.

## Quick start

```ts
import { generateAdaptiveHarmony } from 'adaptive-harmony';

const result = generateAdaptiveHarmony({ primary: '#6750A4' });
console.log(result.primary.assignedShade); // 700
console.log(result.shades[50]); // #F5F3FF
console.log(result.shades[500]); // #9D85E7
console.log(result.shades[700]); // #6750A4
console.log(result.shades[950]); // #14082D
console.log(result.metadata.algorithmVersion); // 2.0.0
```

Printed output:

```text
700
#F5F3FF
#9D85E7
#6750A4
#14082D
2.0.0
```

A non-throwing variant is also available:

```ts
import { tryGenerateAdaptiveHarmony } from 'adaptive-harmony';

const outcome = tryGenerateAdaptiveHarmony({ primary: '#f60' });
if (outcome.ok) {
  console.log(outcome.value.shades[500]);
} else {
  console.error(outcome.error.code, outcome.error.message);
}
```

`parseHex` is exposed for strict HEX validation on its own:

```ts
import { parseHex } from 'adaptive-harmony';

const parsed = parseHex('#f60');
if (parsed.ok) {
  console.log(parsed.value.normalized); // '#FF6600'
  console.log(parsed.value.rgb); // { r: 255, g: 102, b: 0 }
}
```

## Options reference

`generateAdaptiveHarmony(options: unknown)` and
`tryGenerateAdaptiveHarmony(options: unknown)` accept a plain object with a required
`primary` key and an optional `slot` key:

| Key       | Type     | Description                                                                                 |
| --------- | -------- | ------------------------------------------------------------------------------------------- |
| `primary` | `string` | Strict `#RGB` or `#RRGGBB` hex color. No trimming, coercion, or color-name parsing.         |
| `slot`    | `Shade`  | Optional. Pins the primary to this shade. Impossible pins return `SCALE_VALIDATION_FAILED`. |

The TypeScript interface `AdaptiveHarmonyOptions` describes the valid shape, while
the runtime accepts `unknown` and rejects anything outside the contract with
`INVALID_OPTIONS`. Both functions never echo more than 32 characters of caller
input in error messages. `tryGenerateAdaptiveHarmony` never throws and returns
`Result<AdaptiveHarmonyResult, ColorEngineError>`.

## Result reference

`AdaptiveHarmonyResult` is deeply frozen plain data (no class instances, Maps, or
shared mutable references). Its `primary` field is an `AdaptiveHarmonyPrimary`:
`input` is the caller's exact string, `normalized` the uppercase `#RRGGBB`,
`assignedShade` the dynamically positioned slot, `isAchromatic` whether the
primary has (unrounded) chroma below `1e-6`, and `oklch` its OKLCH coordinates.
The `oklch` numbers are **rounded for cross-engine reproducibility** — `l` and
`c` to 6 decimal places, `h` to 4 decimal places (a hue that rounds to 360 is
reported as 0) — so the public numbers are identical across JavaScript engines.
Rounding is display-only: slot assignment, shade generation, and
`isAchromatic` use the unrounded values, and every HEX value is unchanged:

```ts
interface AdaptiveHarmonyResult {
  readonly mode: 'adaptive-harmony';
  readonly primary: {
    readonly input: string; // exact caller string
    readonly normalized: string; // uppercase #RRGGBB
    readonly assignedShade: Shade; // 50|100|...|950, dynamically positioned
    readonly oklch: { readonly l: number; readonly c: number; readonly h: number }; // rounded: l/c 6dp, h 4dp
    readonly isAchromatic: boolean;
  };
  readonly shades: Readonly<Record<Shade, string>>; // 11 uppercase #RRGGBB values
  readonly metadata: {
    readonly colorSpace: 'OKLCH';
    readonly algorithmVersion: string; // ALGORITHM_VERSION
    readonly warnings: readonly AdaptiveHarmonyWarning[];
  };
}
```

`AdaptiveHarmonyWarning` has the JSON-safe shape
`{ code, shade, message, value?, limit?, shades? }`: `shade` is a `Shade` or
`null` (never `undefined`) for scale-wide warnings, `value` is the measured
quantity rounded to 6 decimal places, `limit` is the threshold it was compared
against, and `shades` is the `[Shade, Shade]` pair for warnings that concern
two adjacent shades. Optional fields are omitted rather than set to
`undefined`. `ScaleIssue` is the internal validation issue type (it adds
`severity`, and the same optional `value`/`limit`/`shades` fields);
`ScaleIssueCode` and `ScaleIssueSeverity` are its code/severity unions.

The public exports from the package root are:

- Values: `generateAdaptiveHarmony`, `tryGenerateAdaptiveHarmony`, `parseHex`,
  `ColorEngineError`, `COLOR_ERROR_MESSAGES`, `ALGORITHM_VERSION`, `SHADES`,
  `generateAdaptivePalette`, `tryGenerateAdaptivePalette` (also available from
  the `adaptive-harmony/palette` subpath).
- Types: `Shade`, `AdaptiveHarmonyResult`, `AdaptiveHarmonyPrimary`,
  `AdaptiveHarmonyOptions`, `AdaptiveHarmonyWarning`, `ScaleIssue`,
  `ScaleIssueCode`, `ScaleIssueSeverity`, `ColorEngineErrorCode`,
  `ColorEngineErrorOptions`, `ParseHexResult`, `ColorError`, `ColorErrorCode`,
  `ParsedHex`, `Result`, `AdaptivePalette`, `PaletteRole`, `PaletteOptions`,
  `SecondaryOptions`, `SecondaryDerivation`, `PaletteIssue`, `PaletteIssueCode`,
  `PaletteDirection`.

## Palette (secondary colour)

`generateAdaptivePalette` builds the primary scale and a secondary analogous
scale: it rotates the primary hue by 30 degrees (clockwise by default), keeps
a similar lightness and a slightly lower colour strength, then builds the
secondary's 11 shades from that base colour. Gray primaries have no usable
hue, so their secondary mirrors the primary. A non-throwing variant,
`tryGenerateAdaptivePalette`, returns the same `Result` shape as
`tryGenerateAdaptiveHarmony`. The palette types are `AdaptivePalette`,
`PaletteRole`, `PaletteOptions`, `SecondaryOptions`, `SecondaryDerivation`,
`PaletteIssue`, `PaletteIssueCode`, and `PaletteDirection`, also available
from the `adaptive-harmony/palette` subpath.

```ts
import { generateAdaptivePalette } from 'adaptive-harmony';

const palette = generateAdaptivePalette({ primary: '#6750A4' });
console.log(palette.mode);
console.log(palette.roles.secondary.primary.normalized);
console.log(palette.roles.secondary.derivation.intendedHue);
console.log(palette.metadata.warnings.length);
```

```text
adaptive-palette
#7D4D82
323.7091
0
```

| Option                | Type            | Description                                                             |
| --------------------- | --------------- | ----------------------------------------------------------------------- |
| `primary`             | `string`        | Strict `#RGB` or `#RRGGBB` hex color, as for `generateAdaptiveHarmony`. |
| `secondary.angle`     | `number`        | Optional hue rotation in degrees, from 15 to 60. Default 30.            |
| `secondary.direction` | `'cw' \| 'ccw'` | Optional rotation direction. Default `'cw'`; `'ccw'` rotates backwards. |

Palette warnings (`result.metadata.warnings`, each `{ code, role, message, value?, limit? }`):

| Code                  | Plain-language meaning                                            |
| --------------------- | ----------------------------------------------------------------- |
| `PRIMARY_ACHROMATIC`  | The primary has no usable hue, so the secondary mirrors it.       |
| `ROLES_TOO_CLOSE`     | The secondary base is too close to the primary to tell apart.     |
| `SECONDARY_HUE_DRIFT` | After rounding to HEX, the secondary hue drifted from its target. |
| `SECONDARY_CLIPPED`   | The secondary chroma was reduced to fit the sRGB gamut.           |

## Error codes

Every exception from `generateAdaptiveHarmony` is a `ColorEngineError` with a
`code`, `message`, and optional `parseCode`, `issues`, or `cause`. The `code`
is a `ColorEngineErrorCode` (`'INVALID_OPTIONS' | 'INVALID_PRIMARY' |
'SCALE_VALIDATION_FAILED' | 'INTERNAL_ERROR'`). The optional constructor
payload is described by `ColorEngineErrorOptions`:
`{ issues?: readonly ScaleIssue[]; parseCode?: ColorErrorCode; cause?: unknown }`
— `issues` are the frozen error-severity `ScaleIssue`s for
`SCALE_VALIDATION_FAILED`, `parseCode` is the underlying hex parse code for
`INVALID_PRIMARY`, and `cause` is the original exception for `INTERNAL_ERROR`.

| Code                      | Meaning                                                                                                                                                 | Payload                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `INVALID_OPTIONS`         | Options are not a plain object with exactly one `primary` key (non-object, array, null, unknown key, missing/undefined primary, throwing getter/proxy). | —                                               |
| `INVALID_PRIMARY`         | `options.primary` failed strict HEX parsing.                                                                                                            | `parseCode`: the underlying `ColorErrorCode`    |
| `SCALE_VALIDATION_FAILED` | A generated scale failed one or more validation checks.                                                                                                 | `issues`: frozen `ScaleIssue[]` of error issues |
| `INTERNAL_ERROR`          | An unexpected exception occurred in the pipeline.                                                                                                       | `cause`: the original exception                 |

`parseHex` returns a `ParseHexResult` — the shared `Result` type,
`Result<ParsedHex, ColorError>` — where `ParsedHex` is
`{ input, normalized, rgb: { r, g, b } }` and `ColorError` is
`{ code: ColorErrorCode, message }`. `COLOR_ERROR_MESSAGES` is the frozen
`Record<ColorErrorCode, string>` mapping each code below to its plain-language
message (for example `NOT_A_STRING: 'Hex color must be a string.'`).

Underlying `parseHex` codes (`ColorErrorCode`) carried by `INVALID_PRIMARY.parseCode`:

| Code                | Meaning                                                    |
| ------------------- | ---------------------------------------------------------- |
| `NOT_A_STRING`      | `primary` is not a primitive string.                       |
| `EMPTY_INPUT`       | `primary` is an empty string.                              |
| `MISSING_HASH`      | `primary` does not begin with `#`.                         |
| `INVALID_LENGTH`    | Fewer or more than 3 or 6 digits after `#`.                |
| `INVALID_CHARACTER` | A character outside `0-9`, `a-f`, `A-F` appears after `#`. |

## Warning codes

Warnings do not fail generation; they are returned in `result.metadata.warnings`.
All other validation codes are errors and surface as `SCALE_VALIDATION_FAILED`
with `issues`.

Every warning is `{ code, shade, message, value, limit, shades? }` with a
plain-language `message` that includes the measured number and the limit:

| Code                 | `shade`                      | `shades`                                | `value` / `limit`              | Message example                                                                                                                     |
| -------------------- | ---------------------------- | --------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `MIN_LIGHTNESS_STEP` | the darker shade of the pair | `[lighter, darker]`                     | lightness step / `0.02`        | "Shades 50 and 100 are only 0.019579 apart in lightness (minimum 0.02), so they may look nearly identical."                         |
| `STEP_RATIO`         | `null` (scale-wide)          | `[lighter, darker]` of the largest step | normalized max/min ratio / `4` | "The largest lightness step, between shades 50 and 100, is 4.1003 times the smallest step (limit 4), so the scale may look uneven." |
| `HUE_DRIFT`          | the drifting shade           | —                                       | hue drift in degrees / `5`     | "Shade 900 drifts 5.2 degrees in hue from your primary after rounding to HEX (limit 5)."                                            |

Error-only validation codes (never appear in `metadata.warnings`):
`STRUCTURE_INVALID`, `ANCHOR_NOT_EXACT`, `INTENDED_LIGHTNESS_ORDER`,
`HEX_LIGHTNESS_ORDER`, `DUPLICATE_HEX`, `OUT_OF_GAMUT`,
`HEX_ROUNDTRIP_DRIFT`, `NEUTRAL_CHROMA`, `MIN_LIGHTNESS_STEP_FLOOR`,
`HUE_MISMATCH`, `ENDPOINT_DEVIATION`.

## Versioning and golden-test policy

`ALGORITHM_VERSION` (currently `2.0.0`) identifies the exact generated output.
Any change that alters generated HEX values, primary analysis, assigned slots,
or warnings is a breaking algorithm change:

1. Bump `ALGORITHM_VERSION` in `src/adaptive-harmony/constants.ts`.
2. Regenerate `tests/regression/golden.json` with `pnpm golden:update`
   (`scripts/update-golden.ts`).
3. Review the golden diff before committing; `tests/regression/golden.test.ts`
   fails on any unexplained difference and points to these steps.

See `docs/ALGORITHM.md` for the full pipeline and the audit data behind every
constant.

## Using the scale accessibly

- Text: use shade 700 or darker on shade 50, and 800 or darker on shade 100.
- Shade 600 on 50 often fails WCAG 4.5:1. Do not use it for normal text.
- `500` is not necessarily your input color. Read `primary.assignedShade`.
- While a color picker is being dragged, pass the first `assignedShade` back as `slot`.
  If that returns an error, call again without `slot`.

## Limitations

- **Strict HEX input only.** `#RGB` and `#RRGGBB` are accepted; color names,
  `rgb()`/`hsl()`/`oklch()`, CSS variables, leading/trailing whitespace, and
  alpha channels are rejected. Invalid input is never silently corrected.
- **Dynamic slot positioning.** The primary is placed at the shade whose anchor
  lightness is closest to its OKLCH lightness, so `#6750A4` lands on shade `700`
  with `shades[500] = '#9D85E7'` rather than being forced to shade `500`. The
  assigned slot always reproduces the normalized input HEX exactly.
- **Re-seeding is approximate.** Regenerating from a shade gives a similar but
  not identical scale (median OKLab distance 0.02, p95 up to 0.15 between
  corresponding shades), because the new primary sits at a different slot with
  its own lightness/chroma profile.
- **8-bit sRGB only.** Derived shades are gamut-fitted in sRGB and rounded to
  `#RRGGBB`; wide-gamut display color spaces are not supported.
- **Performance.** End-to-end `generateAdaptiveHarmony` over 100,000 seeded
  HEX colors: mean 0.047 ms, p50 0.041 ms, p95 0.072 ms, p99 0.140 ms
  (budget: p99 < 0.25 ms, 21,327 calls/s); a 10,000-call loop runs at
  31,273 calls/s (0.032 ms/call). See `scripts/audit/audit-stage6-perf-report.txt`
  for measured values.

## Examples

- `examples/basic.ts` — generating and inspecting a scale.
- `examples/error-handling.ts` — handling `ColorEngineError` and using the
  non-throwing variant.

Run both with `pnpm examples`.
