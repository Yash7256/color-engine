/** Stryker config for the public entry, error class, and scale validation. */
export default {
  mutate: [
    'src/adaptive-harmony/entry.ts',
    'src/adaptive-harmony/errors.ts',
    'src/adaptive-harmony/validate-scale.ts',
  ],
  testFiles: [
    'tests/adaptive-harmony/entry.test.ts',
    'tests/adaptive-harmony/warnings.test.ts',
    'tests/adaptive-harmony/validate-scale.test.ts',
  ],
  plugins: ['@stryker-mutator/vitest-runner'],
  testRunner: 'vitest',
  reporters: ['clear-text', 'json'],
  coverageAnalysis: 'off',
  concurrency: 4,
  dryRunTimeoutMinutes: 10,
  timeoutMS: 300000,
  cleanTempDir: 'always',
};
