# Contributing

## Setup

Requires Node.js >= 22 (see `engines` in `package.json`; CI tests Node 22, 24,
and 26 on Ubuntu and Windows) and pnpm (the version is pinned via
`packageManager`).

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## Scripts

| Script                                     | Purpose                                                                                                                                   |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm format:check`          | ESLint (one-off audit scripts under `scripts/audit/` are excluded) and Prettier checks.                                                   |
| `pnpm typecheck`                           | `tsc --noEmit`.                                                                                                                           |
| `pnpm test`                                | Fast default test tier (< 30 s). Coverage thresholds are 100% on this tier alone.                                                         |
| `pnpm test:heavy`                          | Multi-second sweeps (636k public sweep, 100k property run, malformed-options and robustness sweeps). Runs in the weekly Nightly workflow. |
| `pnpm test:coverage`                       | Default tier with v8 coverage and 100% thresholds.                                                                                        |
| `pnpm test:engines`                        | Cross-engine digest comparison in Node, Chromium, Firefox, and WebKit (nightly installs Playwright browsers first).                       |
| `pnpm full-cube`                           | Full 16,777,216-color public sweep; writes `tests/acceptance/full-cube.sha256`.                                                           |
| `pnpm check:package` / `pnpm test:package` | publint/attw checks and packed-tarball consumer tests (offline; uses the repo's TypeScript).                                              |
| `pnpm audit:prod`                          | `pnpm audit --prod` — must be clean (zero runtime dependencies).                                                                          |
| `pnpm golden:update`                       | Regenerate `tests/regression/golden.json` after an intentional algorithm change (bump `ALGORITHM_VERSION` first).                         |
| `pnpm examples`                            | Run the runnable examples.                                                                                                                |

Generation logic is frozen by the golden regression: any change to generated
HEX values, primary analysis, assigned slots, or warnings requires bumping
`ALGORITHM_VERSION` and regenerating the golden fixtures.

## Releases

Releases are managed with [Changesets](https://github.com/changesets/changesets)
(configuration in `.changeset/config.json`):

1. For every user-visible change, run `pnpm changeset`, describe the change,
   and pick a semver bump. Commit the generated changeset file.
2. When a release is due, run `pnpm version-packages` to bump versions and
   update `CHANGELOG.md`, then commit.
3. Publishing is **not wired up yet** (no release workflow exists; see
   `docs/CI-CD-AUDIT.md`). The package is also still marked
   `"private": true`. When publishing is approved, add a Changesets publish
   workflow (`changesets/action`), remove `private`, and configure npm
   trusted publishing or an `NPM_TOKEN` secret.
