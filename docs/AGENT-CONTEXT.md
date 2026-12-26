# Agent context (T0 recon for Step 1: secondary colour)

Recorded from source on branch `main` at HEAD `e5c9b72`. Signatures below are
copied exactly from the files named.

## `generateAdaptiveHarmony`

`src/adaptive-harmony/entry.ts:254`

```ts
export function generateAdaptiveHarmony(options: unknown): AdaptiveHarmonyResult {
```

## `tryGenerateAdaptiveHarmony`

`src/adaptive-harmony/entry.ts:287-289`

```ts
export function tryGenerateAdaptiveHarmony(
  options: unknown,
): Result<AdaptiveHarmonyResult, ColorEngineError> {
```

## `AdaptiveHarmonyOptions`

`src/adaptive-harmony/entry.ts:15-20`

```ts
export interface AdaptiveHarmonyOptions {
  /** Strict `#RGB` or `#RRGGBB` primary color; no trimming or coercion. */
  readonly primary: string;
  /** Optional: pin the primary to this shade, e.g. while dragging a color picker. */
  readonly slot?: Shade;
}
```

**Does `generateAdaptiveHarmony` accept any option besides `primary`?**
Yes — one optional key, `slot?: Shade` (the slot lock). Runtime validation is
in `readOptions` (`src/adaptive-harmony/entry.ts:99`): allowed keys are
`primary` (required) and `slot` (optional, must be a valid `Shade`).

## `AdaptiveHarmonyResult` (full definition)

`src/adaptive-harmony/entry.ts:66-75`

```ts
export interface AdaptiveHarmonyResult {
  readonly mode: 'adaptive-harmony';
  readonly primary: AdaptiveHarmonyPrimary;
  readonly shades: Readonly<Record<Shade, string>>;
  readonly metadata: {
    readonly colorSpace: 'OKLCH';
    readonly algorithmVersion: string;
    readonly warnings: readonly AdaptiveHarmonyWarning[];
  };
}
```

Referenced types in the same file: `AdaptiveHarmonyPrimary` (lines 23-43:
`input`, `normalized`, `assignedShade`, `oklch { l, c, h }`, `isAchromatic`)
and `AdaptiveHarmonyWarning` (lines 56-63: `code`, `shade: Shade | null`,
`message`, `value?`, `limit?`, `shades?`).

## `ColorEngineError` and all error codes

`src/adaptive-harmony/errors.ts`

```ts
export type ColorEngineErrorCode =
  /** Options are not a plain object with exactly one `primary` key. */
  | 'INVALID_OPTIONS'
  /** `options.primary` failed strict hex parsing; see `parseCode`. */
  | 'INVALID_PRIMARY'
  /** A generated scale failed validation; see `issues`. */
  | 'SCALE_VALIDATION_FAILED'
  /** An unexpected exception occurred; see `cause`. */
  | 'INTERNAL_ERROR';

export interface ColorEngineErrorOptions {
  readonly issues?: readonly ScaleIssue[];
  readonly parseCode?: ColorErrorCode;
  readonly cause?: unknown;
}

export class ColorEngineError extends Error {
  readonly code: ColorEngineErrorCode;
  declare readonly issues?: readonly ScaleIssue[];
  declare readonly parseCode?: ColorErrorCode;
  declare readonly cause?: unknown;

  constructor(code: ColorEngineErrorCode, message: string, options: ColorEngineErrorOptions = {}) {
```

All error codes: `INVALID_OPTIONS`, `INVALID_PRIMARY`,
`SCALE_VALIDATION_FAILED`, `INTERNAL_ERROR`.

## `maxChromaAt`

`src/core/gamut-mapping.ts:134`

```ts
export function maxChromaAt(l: number, h: number): number {
```

## `oklchToHex`

`src/core/color-conversion.ts:190`

```ts
export function oklchToHex(color: OKLCH): string {
```

## `hexToOklch`

`src/core/color-conversion.ts:174`

```ts
export function hexToOklch(hex: string): Result<OKLCH, ColorError> {
```

## `oklabDistance`

`src/core/color-math.ts:60`

```ts
export function oklabDistance(a: OKLab | OKLCH, b: OKLab | OKLCH): number {
```

## `normalizeHue`

`src/core/color-math.ts:34`

```ts
export function normalizeHue(degrees: number): number {
```

## `ALGORITHM_VERSION`

`src/adaptive-harmony/constants.ts:6`

```ts
export const ALGORITHM_VERSION = '2.0.0';
```

## Deep-freeze helper

There is **no** shared deep-freeze helper function in `src/`. Freezing is done
inline with `Object.freeze` at each level: in `buildResult`
(`src/adaptive-harmony/entry.ts`, e.g. primary/oklch/shades/metadata/warnings
objects and arrays are each wrapped in `Object.freeze(...)`), in
`generateShades` (`src/adaptive-harmony/shade-generation.ts`, per-entry and
per-oklch `Object.freeze`), and in the `ColorEngineError` constructor for
`issues`.

## Seeded random helper used by existing tests

Shared helper — `scripts/audit/audit-stage5-lib.ts:10`:

```ts
export function mulberry32(seed: number): () => number {
```

Existing tests import it as `../../scripts/audit/audit-stage5-lib` (e.g.
`tests/acceptance/entry-properties.test.ts`). Two heavy test files instead
define a local `mulberry32` copy: `tests/core/gamut-mapping-heavy.test.ts` and
`tests/adaptive-harmony/shade-generation-heavy.test.ts`.

## `vitest.config.ts` coverage include and thresholds

`vitest.config.ts:19-36`

```ts
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/coverage/**', ...HEAVY_TESTS],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/index.ts', 'src/**/*types.ts'],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
```

## `package.json` exports map and scripts

```json
{
  "exports": {
    ".": {
      "types": {
        "import": "./dist/index.d.ts",
        "require": "./dist/index.d.cts"
      },
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    }
  },
  "main": "./dist/index.cjs",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "scripts": {
    "build": "tsdown",
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "lint:fix": "eslint . --fix",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "test": "vitest run",
    "test:heavy": "vitest run --config vitest.heavy.config.ts",
    "test:coverage": "vitest run --coverage",
    "test:engines": "node scripts/cross-engine.mjs",
    "test:package": "tsx scripts/test-package.ts",
    "full-cube": "node scripts/full-cube.mjs",
    "audit:prod": "pnpm audit --prod",
    "check:package": "publint run --pack pnpm && attw --pack .",
    "changeset": "changeset",
    "version-packages": "changeset version",
    "release": "pnpm build && changeset publish",
    "roundtrip:all": "node --experimental-strip-types scripts/roundtrip-all.ts",
    "survey": "tsx scripts/scale-survey.ts",
    "golden:update": "tsx scripts/update-golden.ts",
    "examples": "tsx examples/basic.ts && tsx examples/error-handling.ts"
  }
}
```

## Baseline test run (T0)

`pnpm test` on 2026-12-26: **330 passed** (19 test files), Duration **2.20s**.
