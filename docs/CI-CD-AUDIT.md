# CI/CD audit — Color-Engine

Audit of GitHub automation for industry-ready operation of this public,
zero-runtime-dependency TypeScript library (verified via the GitHub API:
repo `Yash7256/color-engine` is **public**, default branch `main`, and
`main` currently has **no branch protection**).

## Stripped-down set now in place

| File                            | Purpose                                                                                                                  | Trigger                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| `.github/workflows/ci.yml`      | Core CI gate: lint, format check, typecheck, test, build, package checks, `audit:prod` on Ubuntu+Windows × Node 22/24/26 | Push + pull request             |
| `.github/workflows/nightly.yml` | Heavy sweeps (`test:heavy`) and cross-engine determinism (`test:engines` in Chromium/Firefox/WebKit) on Node 24          | Weekly (Sun 03:00 UTC) + manual |
| `.github/workflows/codeql.yml`  | CodeQL static analysis (`javascript-typescript`, `security-extended` queries)                                            | Push/PR to `main` + weekly      |
| `.github/dependabot.yml`        | Weekly grouped npm updates (minor/patch, max 5 PRs) and GitHub Actions updates                                           | Schedule (Mondays)              |

Removed in the strip-down: the disabled hand-rolled `release.yml`
placeholder (publishing is not decided yet; see below) and the daily
nightly cadence (weekly is sufficient regression coverage given per-push
CI). `ci.yml` gained least-privilege `permissions: contents: read`,
superseded-run cancellation (`concurrency`), and job timeouts.

## Useful actions to add later, by stage

**At publish time (do not add yet — package is still `private: true`):**

- **Changesets publish workflow** (`changesets/action@v1`): opens a
  “Version Packages” PR on pushes to `main` and publishes to npm when that
  PR merges. This replaces the removed hand-rolled release workflow.
  Requires: remove `private`, configure npm access — preferably
  **trusted publishing (OIDC)** plus `--provenance` attestations instead of
  a long-lived `NPM_TOKEN`.
- **Tag protection** for release tags (settings, at publish time).

**Adopt as the project grows (all work well on this public repo):**

- **OpenSSF Scorecard** (weekly): supply-chain posture scoring published
  to the Security tab (branch protection, pinned dependencies, token
  permissions, etc.). Good signal for an industry-facing library.
- **actionlint** in CI: lints the workflow YAML itself.
- **Coverage dashboard** (e.g. Codecov): optional — the 100% coverage
  threshold is already enforced by the CI test job itself.
- **Stale issue/PR closer** and **PR labeler**: only once there is a
  contributor/issue volume to manage.
- **Commit-message enforcement** (commitlint): the history already follows
  Conventional Commits; enforce only when collaborators join.

**Not useful here:** Docker publish (library, no container), deploy
previews (no hosted app), Release Drafter (Changesets owns the changelog),
welcome/label bots (single-maintainer project).

## Repository settings checklist (not workflow files)

These are GitHub settings, not YAML — check them in Settings → Branches /
Security:

- [ ] **Branch protection or ruleset on `main`** (currently none):
      require a PR, require the CI matrix + CodeQL checks to pass, require
      branches to be up to date, block force-pushes/deletions.
- [ ] **Dependabot alerts + security updates** enabled.
- [ ] **Secret scanning + push protection** enabled.
- [ ] **Code scanning**: use the committed `codeql.yml` (advanced setup)
      _or_ GitHub’s default setup — not both.
- [ ] **Actions default permissions** left read-only workflow-wide, with
      per-job escalations only where needed (e.g. future publish job).
- [ ] Consider **SHA-pinning** action versions for supply-chain hardening
      later; Dependabot’s `github-actions` updates keep pins current.

Supporting files added with this audit: `.github/CODEOWNERS`
(`* @Yash7256`) and `.github/pull_request_template.md`.
