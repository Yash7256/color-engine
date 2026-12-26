import { defineConfig } from 'vitest/config';

/**
 * Default (fast) tier: `pnpm test` must finish in under 30 seconds.
 * Multi-second sweeps live in the heavy tier (`pnpm test:heavy`,
 * vitest.heavy.config.ts, nightly CI) with the same assertions:
 * the 636,056-color public sweep, the 100,000-color property run, the
 * malformed-options run, and the validateScale robustness sweep.
 */
export const HEAVY_TESTS = [
  'tests/acceptance/public-pipeline-sweep.test.ts',
  'tests/acceptance/entry-properties.test.ts',
  'tests/acceptance/entry-malformed.test.ts',
  'tests/acceptance/validate-robustness.test.ts',
  'tests/core/gamut-mapping-heavy.test.ts',
  'tests/adaptive-harmony/shade-generation-heavy.test.ts',
  'tests/palette/palette.property-heavy.test.ts',
] as const;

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
