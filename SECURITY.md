# Security policy

## Supported versions

The package is pre-release (`0.1.0`, not yet published) and has **zero runtime
dependencies**. Security fixes land on `main` and ship with the next release.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's security advisory
flow for this repository ("Report a vulnerability" under the Security tab)
rather than opening a public issue. Include the affected version, a minimal
reproduction, and the impact you observed.

## Supply-chain posture

- Runtime dependencies: **none** (`pnpm audit --prod` is clean in CI).
- Development dependencies are pinned in `pnpm-lock.yaml`; CI installs with
  `--frozen-lockfile`.
- Resolved devDependency advisories and the pnpm overrides used to clear
  them are documented in `docs/SECURITY-NOTES.md`.
