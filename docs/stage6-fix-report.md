# Stage 6 fix report

Scope was `src/adaptive-harmony/index.ts` and entry files (`entry.ts`,
`errors.ts`), tests, docs, tooling, and CI. Shade generation logic from
Stages 2–5 was not changed: HEX outputs are identical to Stage 6 (golden
shade values unchanged; full-cube warning counts match the Stage 5
calibration exactly — `HUE_DRIFT` 1,588, `MIN_LIGHTNESS_STEP` 27,525,
`STEP_RATIO` 29,222).

## 1. Deterministic public numbers

`primary.oklch` is rounded in `buildResult`: `l`/`c` to 6 decimal places,
`h` to 4, and a hue rounding to 360 is reported as 0. `isAchromatic` still
comes from the unrounded analysis. Example `#6750A4`:
`{ l: 0.495521, c: 0.130457, h: 293.7091 }`. Regenerated
`tests/regression/golden.json` (106 fixtures) and
`tests/acceptance/full-cube.sha256`
(`923e7530874a6db2fa3c6cf373daba1df3d9f45a9c6d236087da791ca9f87ad3`).
README example HEX outputs are unchanged. Rounding is documented in the
README, `docs/ALGORITHM.md`, and the `AdaptiveHarmonyPrimary` JSDoc.

## 2. Warnings shape

Public warnings are `{ code, shade: Shade | null, message, value?, limit?,
shades? }` — JSON-safe, omitting absent optionals, never `undefined`.
`MIN_LIGHTNESS_STEP` and `STEP_RATIO` carry the shade pair; `STEP_RATIO` is
scale-wide (`shade: null`). Messages are plain language with the numbers,
e.g. "Shade 900 drifts 5.2 degrees in hue from your primary after rounding
to HEX (limit 5)." (`#000C18`), "Shades 50 and 100 are only 0.019579 apart
in lightness (minimum 0.02), so they may look nearly identical."
(`#54FFFF`); "The largest lightness step, between shades 50 and 100, is
4.1003 times the smallest step (limit 4), so the scale may look uneven."
(`#99FFA2`). Covered by the table test in
`tests/adaptive-harmony/warnings.test.ts` (every warning code).

## 3. Deleted tracked files

Restored via `git checkout`: `LICENSE`, `.prettierrc.json`, and the other
accidental dotfile deletions `.editorconfig`, `.gitattributes`, `.gitignore`,
`.npmrc`, `.nvmrc`, `.prettierignore` (the last extended with `reports/` and
`scripts/audit/`). Recreated new per the CI/changeset tasks:
`.github/workflows/ci.yml`, `.github/workflows/release.yml` (disabled),
`.changeset/config.json`, `.changeset/README.md`. Confirmed deleted as
superseded (not restored): `src/apca-w3.d.ts`, `src/color/{contrast,convert,
index,interpolate,types}.ts`, `test/{contrast,convert,interpolate}.test.ts`,
`tsup.config.ts` (replaced by `src/core`, `tests/`, `tsdown.config.ts`), and
the stale pending changeset `.changeset/bright-rivers-smile.md`.

## 4. Tooling gates

All 61 one-off `scripts/audit-stage*` files moved to `scripts/audit/`
(imports updated); that folder is excluded from ESLint and Prettier.
Reusable scripts (`roundtrip-all`, `scale-survey`, `update-golden`,
`cross-engine`, `full-cube`, `test-package`) stay linted with Node globals
configured in `eslint.config.mjs`. Prettier was run over the repo.
`pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` all exit 0.
`golden:update` now formats its output through Prettier so regeneration
keeps `format:check` green.

## 5. Test tiers

Default tier (`pnpm test`) excludes the heavy sweeps via
`vitest.config.ts` and finished in **2.04 s** (duration; 2.31 s wall) —
well under 30 s. `pnpm test:heavy` (`vitest.heavy.config.ts`, nightly) runs
the same assertions: 636,056-color public sweep, 100,000-color property
run, malformed-options run, validateScale robustness sweep, plus the 1M
gamut-fitting property test and the 20,000-primary shade-stability sweep
(split into `*-heavy.test.ts` files so their unit siblings stay in the
default tier). Heavy: 6 files, 21 tests passed, 112.89 s duration
(115 s wall). Coverage on the default tier alone is **100%** (451/451
statements, 243/243 branches, 81/81 functions, 428/428 lines).

## 6. Docs

README and `docs/ALGORITHM.md` now document `COLOR_ERROR_MESSAGES`,
`ParseHexResult`, `AdaptiveHarmonyPrimary`, `ColorEngineErrorCode`, and
`ColorEngineErrorOptions`, plus the full export list, the oklch rounding
note, the re-seeding sentence (regenerating from a shade gives a similar
but not identical scale — median OKLab distance 0.02, p95 up to 0.15), the
warnings reference table, and supported environments. The doc-test in
`tests/acceptance/exports-documented.test.ts` checks every runtime value
export and every type exported from `src/index.ts` appears in the docs.

## 7. Supply chain

All 6 moderate devDependency advisories (4× `qs`, 2× `minimatch`, all via
`@stryker-mutator/core`, which is already at its latest release `10.2.0`)
were cleared with pnpm overrides in `package.json`: `qs: ^6.16.1`
(installed 6.17.2) and `@stryker-mutator/core>minimatch: ^11.0.8`
(installed 11.0.18). `pnpm audit` is clean (0 vulnerabilities) and the new
`pnpm audit:prod` (`pnpm audit --prod`) is clean. Resolution details are in
`docs/SECURITY-NOTES.md`. Runtime dependency count remains 0.

## 8. Package consumer test

`scripts/test-package.ts` no longer installs TypeScript from the network:
the tarball is installed with `npm install --offline` and the TypeScript
checks run the repo's own installed `tsc`. ESM, CJS, and TypeScript
(NodeNext) consumers pass.

## 9. Engines and browser support

`engines.node` is now `>=22`. Verified against the Node.js release schedule
on nodejs.org (Dec 2026): Node 20 is end-of-life; 22, 24, and 26 are LTS
lines, which is also the CI matrix. Browser support: modern evergreen
browsers (current Chrome, Edge, Firefox, Safari), verified headlessly in
Chromium, Firefox, and WebKit.

## 10. CI, changesets, security/changelog files

- `.github/workflows/ci.yml`: push/pull request, Ubuntu + Windows × Node
  22/24/26 — frozen install, lint, format:check, typecheck, test, build,
  check:package, test:package, audit:prod.
- `.github/workflows/nightly.yml`: nightly `test:heavy` and cross-engine
  run with Playwright browsers installed.
- `.github/workflows/release.yml`: present but **disabled**
  (`workflow_dispatch` only, job guarded by `if: false`) until publishing
  is decided; enable steps are documented in the file and CONTRIBUTING.
- Changesets initialized with the default config (`.changeset/config.json`,
  access public, baseBranch main; written with init-default content because
  the init prompt needs a TTY), a releases section in `CONTRIBUTING.md`,
  plus `SECURITY.md` and `CHANGELOG.md`.

## 11. Cross-engine determinism

`pnpm test:engines` (`scripts/cross-engine.mjs`) computes a full-JSON
SHA-256 digest over the 656,162-color corpus (seed `0x57A6E6C4`) in Node,
Chromium, Firefox, and WebKit. **All four digests are identical:**
`307b355c99cd5a121ba0e5da18cc0283af9c96deaaa1e0047cc6abb218563374`
(Node 33.08 s, Chromium 41.34 s, Firefox 52.90 s, WebKit 88.66 s; total
220.84 s). Chromium per-call timing over 20,000 calls: p50 0.0000 ms,
p95 0.1000 ms, p99 0.2000 ms (headless timer granularity).

Full-cube discrete-output digest (all 16,777,216 colors, 8 parallel pages,
512 ordered chunk digests — the `full-cube.sha256` format) compared with
the Node digest `923e7530…87ad3`: **Chromium matches** (231.24 s),
**Firefox matches** (306.88 s), **WebKit matches** (387.52 s). The Node
full-cube sweep itself reported 0 throws / 0 bad shades / 0 bad slots /
0 bad JSON-safety over all 16,777,216 colors (58,329 scales with warnings;
script wall 5,871.32 s including a long machine-idle gap after 75% —
progress showed 392 s to 75% at ~32k colors/s).

## 12. Rerun results

| Command                      | Exit | Wall time                                       |
| ---------------------------- | ---- | ----------------------------------------------- |
| `pnpm lint`                  | 0    | 2.53 s                                          |
| `pnpm format:check`          | 0    | 2.49 s                                          |
| `pnpm typecheck`             | 0    | 2.09 s                                          |
| `pnpm test`                  | 0    | 2.31 s (duration 2.04 s)                        |
| `pnpm test:coverage`         | 0    | 3.37 s                                          |
| `pnpm build`                 | 0    | 1.58 s                                          |
| `pnpm check:package`         | 0    | 3.54 s                                          |
| `pnpm test:package`          | 0    | 3.85 s                                          |
| `pnpm audit:prod`            | 0    | 1.15 s                                          |
| `pnpm audit`                 | 0    | 1.64 s                                          |
| `pnpm examples`              | 0    | 0.68 s                                          |
| `pnpm golden:update`         | 0    | 0.98 s                                          |
| `pnpm test:heavy`            | 0    | 115 s (duration 112.89 s)                       |
| `pnpm test:engines`          | 0    | 220.84 s                                        |
| `node scripts/full-cube.mjs` | 0    | 5,871.32 s wall incl. idle gap (~32k/s compute) |
| `pnpm exec stryker run`      | 0    | 56 s                                            |

Bundle size: `dist/index.js` 37,229 B (gzip 11,972 B), `dist/index.cjs`
37,484 B (gzip 12,046 B), `dist/index.d.ts`/`index.d.cts` 8,478 B each.

End-to-end per-call timing (Node, 100,000 seeded colors, built bundle):
mean 0.0442 ms, p50 0.0394 ms, p95 0.0671 ms, p99 0.1249 ms
(22,614 calls/s).

Mutation testing (`stryker.config.mjs`, entry + errors + validate-scale,
report in `reports/mutation/mutation.json`): **entry.ts 100%** (136/136
killed), **errors.ts 100%** (14/14 killed), validate-scale.ts 96.03%
(435 killed, 17 survived, 1 no-coverage of 453). The validate-scale
survivors are the Stage 5 documented equivalent/unreachable categories
(anchor-step guard, gamut-epsilon lower-bound equality, redundant typeof
guards, strict-threshold equalities) plus two new equivalents from the
warnings work: the sentinel element in the normalized-steps array is
removed by the `value > 0` filter, and the largest/smallest reduce
tie-breaks only differ when two normalized steps are exactly equal
(same ratio; only the reported pair could differ). One initially
surviving guard (empty positive-steps) was killed by a new targeted test.
