import { defineConfig } from 'vitest/config';
import { HEAVY_TESTS } from './vitest.config.ts';

/**
 * Heavy tier: multi-second sweeps that are excluded from the default
 * `pnpm test` run. Same assertions, run nightly via `pnpm test:heavy`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: [...HEAVY_TESTS],
  },
});
