# Security notes — devDependency advisories

`pnpm audit` is clean and `pnpm audit --prod` is clean (the package has zero
runtime dependencies, so production consumers are unaffected regardless).
The six moderate advisories previously reported through
`@stryker-mutator/core` (devDependency only) were cleared with pnpm
overrides in `package.json`:

| Advisory            | Package                                             | Issue                                                                                          | Fix                                                                                 |
| ------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| GHSA-q8mj-m7cp-5q26 | `qs` (via `typed-rest-client`)                      | `qs.stringify` crashes with `TypeError` on null/undefined entries in comma-format arrays       | `pnpm.overrides.qs = ^6.16.1` (installed `6.17.2`)                                  |
| GHSA-x5fp-wj9c-mxmx | `qs` (via `typed-rest-client`)                      | array-limit bypass via bracket-key comma parsing                                               | same override                                                                       |
| GHSA-4mjr-xmp4-gh2g | `qs` (via `typed-rest-client`)                      | DoS via attacker-controlled `isBuffer`                                                         | same override                                                                       |
| GHSA-6pq8-jhm2-2vcw | `qs` (via `typed-rest-client`)                      | `qs.stringify` with `arrayFormat: 'comma'` throws on elements with non-callable own `toString` | same override                                                                       |
| GHSA-g3hv-75wg-m249 | `minimatch` (direct dep of `@stryker-mutator/core`) | potential denial of service via globparts amplification                                        | `pnpm.overrides["@stryker-mutator/core>minimatch"] = ^11.0.8` (installed `11.0.18`) |
| GHSA-c859-jr93-m5j4 | `minimatch` (direct dep of `@stryker-mutator/core`) | `minimatch.escape()` output matches more or less than the literal input                        | same override                                                                       |

Notes:

- Upgrading `@stryker-mutator/core` itself was not an option: `10.2.0` is the
  latest release and still depends on the vulnerable transitive ranges
  (`qs` via `typed-rest-client`, `minimatch ~10.2.4`).
- The `minimatch` override is scoped to `@stryker-mutator/core` so other
  consumers (ESLint's own `minimatch@11`) are untouched.
- Re-audit after dependency changes with `pnpm audit`; CI runs
  `pnpm audit:prod` on every push/pull request.
