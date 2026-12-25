# Stage 6 final report â€” public API, contract, packaging, docs, and verification

`ALGORITHM_VERSION = "1.0.0"`. Shade generation (Stages 1â€“5) was not modified;
Stage 6 adds the strict public entry, error contract, golden regression,
large-scale property/sweep/robustness audits, packaging, documentation, and
mutation/coverage/timing verification.

## 1. Options contract table (`tests/adaptive-harmony/entry.test.ts`, 36 tests)

Both `generateAdaptiveHarmony` and `tryGenerateAdaptiveHarmony` accept
`unknown`. Every accepted form generates a deeply frozen result; every rejected
form throws only `ColorEngineError('INVALID_OPTIONS')` with a message that
contains a sanitized preview capped at 32 characters (or `<unprintable>` when
`String(value)` throws).

| Input form                                                                      | Outcome              | Error reason / code                                                                                                           |
| ------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `{ primary: '#6750A4' }`                                                        | accepted             | â€”                                                                                                                           |
| `{ primary: '#f60' }`                                                           | accepted (`#FF6600`) | â€”                                                                                                                           |
| `Object.freeze({ primary: '#6750A4' })`                                         | accepted             | â€”                                                                                                                           |
| `Object.assign(Object.create(null), { primary: '#6750A4' })`                    | accepted             | â€”                                                                                                                           |
| `null`, `undefined`                                                             | rejected             | `INVALID_OPTIONS`, plain-object reason                                                                                        |
| `['#6750A4']`                                                                   | rejected             | `INVALID_OPTIONS`, plain-object reason                                                                                        |
| `'#6750A4'`, `42`, `true`, `() => '#6750A4'`, `new Date(0)`                     | rejected             | `INVALID_OPTIONS`, plain-object reason                                                                                        |
| `#${'A'.repeat(200)}`, `'\n\r\t#\u0000ABC'`, `'  \u0000ab \u0000 cd  '`         | rejected             | `INVALID_OPTIONS`, plain-object reason; â‰¤32-char sanitized preview                                                          |
| `{}`, `{ other: '#6750A4' }`                                                    | rejected             | `INVALID_OPTIONS`, one-`primary`-key reason                                                                                   |
| `{ primary: '#6750A4', extra: 1 }`                                              | rejected             | `INVALID_OPTIONS`, one-`primary`-key reason                                                                                   |
| `{ primary: '#6750A4', [Symbol('extra')]: 1 }`                                  | rejected             | `INVALID_OPTIONS`, one-`primary`-key reason (via `Reflect.ownKeys`)                                                           |
| `Object.defineProperty({ primary: '#6750A4' }, 'hidden', { value: 1 })`         | rejected             | `INVALID_OPTIONS`, one-`primary`-key reason                                                                                   |
| `{ primary: 1, toString() { throw ... } }`                                      | rejected             | `INVALID_OPTIONS`, `<unprintable>` preview                                                                                    |
| `Object.create({ primary: '#6750A4' })`                                         | rejected             | `INVALID_OPTIONS`, plain-object reason (inherited primary)                                                                    |
| `{ get primary() { throw ... } }`, Proxy with throwing `ownKeys`                | rejected             | `INVALID_OPTIONS`, "could not be inspected safely"                                                                            |
| `{ primary: undefined }`                                                        | rejected             | `INVALID_OPTIONS`, missing-value reason                                                                                       |
| Wrong-type / malformed `primary` (`123`, `{}`, `''`, `'6750A4'`, `'#GGG'`, â€¦) | rejected             | `INVALID_PRIMARY` carrying `parseCode` (`NOT_A_STRING`, `EMPTY_INPUT`, `MISSING_HASH`, `INVALID_LENGTH`, `INVALID_CHARACTER`) |

Additional unit tests cover exact result shape and deep freeze, warning mapping
(with injected `validateScale`), `SCALE_VALIDATION_FAILED` carrying frozen issues,
`INTERNAL_ERROR` carrying `cause`, and `ColorEngineError` payload semantics.

## 2. Golden regression (`tests/regression/golden.json`)

- **106 unique fixtures** (â‰¥60 required): Tailwind 500s, brand colors, tinted
  grays, pure grays, lightness extremes, shade-slot boundaries, and hue-wrap
  reds. Literals live in `scripts/stage6-fixtures.ts`.
- `algorithmVersion: "1.0.0"`, `fixtureCount: 106`.
- `tests/regression/golden.test.ts` asserts exact equality of the complete
  `AdaptiveHarmonyResult` for every fixture; all failures include:
  `Golden output changed. Bump ALGORITHM_VERSION and regenerate via scripts/update-golden.ts.`
- Regenerate with `pnpm golden:update` (`scripts/update-golden.ts`).

## 3. Property, sweep, doc-test, and malformed-options runs

| Check                             | Scale                                                           | Result                                                                                                                                                                                                            | Evidence                                                                                     |
| --------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Seeded HEX properties             | 100,000 (`seed 0x51A6E6E6`)                                     | 0 exceptions, 0 wrong key counts, 0 slot mismatches, 0 case/shorthand mismatches (ignoring `primary.input`), 0 unfrozen results, 0 nondeterminism                                                                 | `tests/acceptance/entry-properties.test.ts`                                                  |
| Public API vs internal pipeline   | every 3rd RGB value, `86Â³ = 636,056` colors                    | 0 exceptions, 0 validation failures, 0 mismatches                                                                                                                                                                 | `tests/acceptance/public-pipeline-sweep.test.ts`                                             |
| Malformed options (Vitest subset) | 50,000 seeded (`seed 0x6A1F0B6D`)                               | 0 non-`ColorEngineError` throws, 0 try-variant exceptions/shape errors, 0 >32-char echoes                                                                                                                         | `tests/acceptance/entry-malformed.test.ts`                                                   |
| Malformed options (full audit)    | 1,000,000 seeded (`seed 0x6A1F0B6D`)                            | 52,548 valid results; 947,452 `ColorEngineError` throws (`INVALID_OPTIONS` 850,022, `INVALID_PRIMARY` 97,430); 0 non-`ColorEngineError` throws; 0 try-variant exceptions/shape errors; 0 >32-char echoes; 11.09 s | `scripts/audit/audit-stage6-malformed.ts`, `scripts/audit/audit-stage6-malformed-report.txt` |
| README doc-test                   | quick-start `ts` block + printed `text` block + inline comments | printed output and all inline expectations match the real API                                                                                                                                                     | `tests/acceptance/readme-doctest.test.ts`                                                    |

## 4. Packaging and browser bundle

- `package.json`: `"private": true`, `"sideEffects": false`, `"type": "module"`,
  `exports` with conditional `types` / `import` / `require`, `files: ["dist", "README.md"]`,
  zero runtime dependencies.
- `tsdown.config.ts`: `platform: 'neutral'`, `target: 'es2022'`, ESM + CJS + `.d.ts` / `.d.cts`.
  Output: `dist/index.js` 35.86 kB (gzip 11.48 kB), `dist/index.cjs` 36.11 kB
  (gzip 11.55 kB), `dist/index.d.ts` and `dist/index.d.cts` 7.33 kB each (gzip 2.56 kB).
- `pnpm check:package`: `publint` "All good!" and `attw` "No problems found"
  across `node10`, `node16 (from CJS)`, `node16 (from ESM)`, and `bundler`.
- `pnpm test:package`: packs the tarball and installs it in a temp project
  outside the repo; ESM import, CJS require, and TypeScript ESM/CJS consumers
  (`NodeNext`, `strict`) all pass, including `AdaptiveHarmonyResult` and the
  public error/issue types (`scripts/test-package.ts`).
- Browser bundle (`scripts/audit/audit-stage6-bundle.ts`):
  `esbuild src/index.ts --bundle --minify --platform=browser --format=esm`
  succeeds; minified **14,157 bytes (13.83 KiB)**, gzip **5,692 bytes (5.56 KiB)**,
  **0** Node builtin import specifiers or `process`/`Buffer`/`__dirname` references.
  Report: `scripts/audit/audit-stage6-bundle-report.txt`.

## 5. Documentation and examples

- `README.md`: install, quick start with real output for `#6750A4`, options and
  result reference, error-code table (including `parseHex` codes), warning-code
  table with plain-language meanings, versioning and golden-test policy,
  limitations (strict HEX only, dynamic slot positioning, 8-bit sRGB, performance).
- JSDoc with `@example` on every public function (`generateAdaptiveHarmony`,
  `tryGenerateAdaptiveHarmony`, `parseHex`) and on `ColorEngineError`.
- `docs/ALGORITHM.md`: full pipeline and every constant with its audit source
  (including Stage 5 full-srgb calibration data).
- `examples/basic.ts` and `examples/error-handling.ts`: both run and assert real
  outputs via `pnpm examples`.

## 6. Coverage, mutation testing, and timing

- Full suite: `pnpm test:coverage` â€” **19 files, 326 tests passed**,
  **100% coverage**: 430/430 statements, 225/225 branches, 78/78 functions,
  408/408 lines (v8, 100% thresholds).
- `pnpm typecheck` and `pnpm lint`: clean.
- Stage 6 mutation testing (`stryker.config.mjs`,
  `scripts/audit/audit-stage6-stryker-report.txt`, `reports/mutation/mutation.json`):
  mutating only `src/adaptive-harmony/entry.ts` and `src/adaptive-harmony/errors.ts`
  with only `tests/adaptive-harmony/entry.test.ts`:
  **129 mutants, 129 killed, 0 survived, 0 no-coverage, 0 errors â€” 100.00%**.
  No survivors to justify. (Stage 5 `validate-scale.ts` remains at 96.31% with
  all 16 equivalent/unreachable survivors documented in
  `docs/stage5-mutation-justifications.md`; other Stage 5 gates â€” 50,902 fault
  injections, 1M robustness trials, full 16.7M calibration â€” were not affected
  because shade generation is unchanged.)
- End-to-end `generateAdaptiveHarmony` timing
  (`scripts/audit/audit-stage6-perf.ts`, `scripts/audit/audit-stage6-perf-report.txt`,
  seed `0x51A6E6E6`):

  | Metric                          | Value                                               |
  | ------------------------------- | --------------------------------------------------- |
  | 100,000 random HEX colors: mean | 0.046890 ms/call                                    |
  | p50                             | 0.041200 ms                                         |
  | p95                             | 0.072100 ms                                         |
  | p99                             | 0.140200 ms (**PASS**, budget < 0.25 ms)            |
  | max                             | 7.324600 ms                                         |
  | Throughput (100k sample)        | 21,326.6 calls/s                                    |
  | 10,000-call loop (`#6750A4`)    | 319.77 ms total, 0.031977 ms/call, 31,272.8 calls/s |

## 7. Final public API (`src/index.ts` / `dist/index.d.ts`)

Values:

- `generateAdaptiveHarmony(options: unknown): AdaptiveHarmonyResult`
- `tryGenerateAdaptiveHarmony(options: unknown): Result<AdaptiveHarmonyResult, ColorEngineError>`
- `parseHex(input: unknown): ParseHexResult`
- `ColorEngineError` (with `code`, `message`, optional `issues`, `parseCode`, `cause`)
- `COLOR_ERROR_MESSAGES`
- `ALGORITHM_VERSION` (`"1.0.0"`)
- `SHADES` (`[50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]`)

Types:

- `AdaptiveHarmonyOptions`, `AdaptiveHarmonyPrimary`, `AdaptiveHarmonyResult`,
  `AdaptiveHarmonyWarning`
- `ColorEngineErrorCode`, `ColorEngineErrorOptions`
- `ColorError`, `ColorErrorCode`, `ParseHexResult`, `ParsedHex`, `Result`
- `ScaleIssue`, `ScaleIssueCode`, `ScaleIssueSeverity`, `Shade`

Explicitly **not exported** from the public root: `validateScale`, all Stage 2â€“4
internals, and the `manual/` and `accessibility/` placeholder modules.
