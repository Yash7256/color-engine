# designers-room-engine

A perceptual color engine for designers: OKLCH / OKLab color science, CSS Color 4
parsing and conversion, WCAG 2.x contrast, and APCA advanced contrast analysis —
built with strict TypeScript tooling.

## Install

```sh
npm install designers-room-engine
# or
pnpm add designers-room-engine
```

Requires Node.js ≥ 20. Ships dual ESM + CJS builds with TypeScript declarations:

```ts
import { toOklch, wcagContrast, apcaContrast } from 'designers-room-engine';
```

## Usage

```ts
import {
  apcaContrast,
  deltaEOk,
  formatOklch,
  mixOklch,
  paletteSteps,
  parseColor,
  toHex,
  toOklch,
  wcagContrast,
  wcagLevelForRatio,
} from 'designers-room-engine';

// OKLCH — perceptual authoring space
toOklch('#ff0000');
// { mode: 'oklch', l: 0.627955…, c: 0.257683…, h: 29.23388… }

formatOklch('#ff0000'); // 'oklch(0.628 0.2577 29.2339)'

// Any CSS Color 4 input works: hex, rgb(), hsl(), oklch(), color(display-p3 …), named colors
toHex('oklch(45% 0.31 264)'); // sRGB hex, gamut-mapped
parseColor('not-a-color'); // throws TypeError

// OKLab color difference (ΔE OK): 0 = identical, ~0.02 ≈ one JND
deltaEOk('#ff0000', '#0000ff');

// WCAG 2.x contrast (1–21, symmetric)
wcagContrast('#767676', '#ffffff'); // 4.5422… — the canonical AA gray
wcagLevelForRatio(4.5); // 'AA'

// APCA 0.1.9 lightness contrast — polarity sensitive, text first
apcaContrast('#000000', '#ffffff'); // ≈ 106.0 (dark on light)
apcaContrast('#ffffff', '#000000'); // ≈ -107.9 (light on dark)

// Perceptual gradients and palettes, mixed in OKLCH
mixOklch('#000000', '#ffffff', 0.5); // '#636363'
paletteSteps('#000000', '#ffffff', 3); // ['#000000', '#636363', '#ffffff']
```

### Notes

- **WCAG** functions assume opaque colors (as the WCAG definition does); alpha is
  ignored there. `apcaContrast` composites translucent text over its background.
- **APCA** is polarity-sensitive: pass the text color first. Positive `Lc` means
  dark text on a light background, negative means light on dark. As a rough guide,
  |Lc| 60 ≈ WCAG 4.5:1.

## Technology stack

| Area            | Technology          | Responsibility                                                                                           |
| --------------- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| Language        | TypeScript (strict) | Type safety (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, …)                      |
| Runtime/tooling | Node.js ≥ 20        | Development and package tooling                                                                          |
| Testing         | Vitest              | Unit, integration and regression tests                                                                   |
| Build           | tsup                | ESM, CJS and TypeScript declaration bundles                                                              |
| Quality         | ESLint + Prettier   | Linting and formatting                                                                                   |
| Color           | OKLCH / OKLab       | Perceptual representation and color-difference calculations (via [culori](https://culori.space/))        |
| Color           | sRGB / CSS Color 4  | Parsing, conversion and serialization of CSS colors (via culori)                                         |
| Accessibility   | WCAG 2.x            | Contrast ratios and AA/AAA grading (implemented in `src/color/contrast.ts`)                              |
| Accessibility   | APCA 0.1.9          | Advanced perceptual contrast (via [apca-w3](https://github.com/Myndex/apca-w3))                          |
| Packages        | pnpm                | Package management (pinned via `packageManager`)                                                         |
| CI/release      | GitHub Actions      | Lint, format, typecheck, test and build on Node 20/22/24; Changesets-driven npm releases with provenance |
| Versioning      | Changesets          | Version bumps and changelogs                                                                             |

Turborepo is intentionally **not** included: this is a single-package repository.
Add Turborepo (and a `pnpm-workspace.yaml` with `packages/*`) only when the repo
actually grows multiple packages.

## Scripts

| Script                                                 | Description                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| `pnpm build`                                           | Bundle ESM + CJS + declarations to `dist/` (tsup)              |
| `pnpm dev`                                             | Watch-mode build                                               |
| `pnpm typecheck`                                       | `tsc --noEmit`, strict mode                                    |
| `pnpm lint` / `pnpm lint:fix`                          | ESLint (flat config)                                           |
| `pnpm format` / `pnpm format:check`                    | Prettier write / check                                         |
| `pnpm test` / `pnpm test:watch` / `pnpm test:coverage` | Vitest                                                         |
| `pnpm changeset`                                       | Add a changeset describing your change (required for releases) |
| `pnpm version-packages`                                | Apply changesets: bump versions, update `CHANGELOG.md`         |
| `pnpm release`                                         | Build and publish to npm via Changesets                        |

## Repository layout

```
src/color/convert.ts      Parsing + OKLCH/OKLab/sRGB conversion and serialization
src/color/contrast.ts     WCAG 2.x contrast, APCA, ΔE OK
src/color/interpolate.ts  OKLCH mixing and palette gradients
src/color/types.ts        Public types (ColorInput, Rgb255, WcagOptions, …)
src/apca-w3.d.ts          Local typings for apca-w3 (ships none)
test/                     Vitest suites mirroring src/color/
.github/workflows/        CI and Changesets release automation
.changeset/               Changesets config + pending changesets
```

## Contributing

```sh
pnpm install
pnpm test        # tests
pnpm lint        # lint + format check (`pnpm format` to fix)
pnpm typecheck
pnpm build
```

For any user-facing change, add a changeset (`pnpm changeset`) and pick a bump:
`patch` (fixes), `minor` (features), `major` (breaking changes). Merging the
auto-created "version packages" PR publishes to npm via GitHub Actions
(requires an `NPM_TOKEN` repository secret).

## License

MIT — see [LICENSE](./LICENSE). APCA (`apca-w3`) is used under the W3 license
for web-content accessibility guidance.
