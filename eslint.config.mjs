import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const nodeGlobals = {
  Buffer: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  clearInterval: 'readonly',
  clearTimeout: 'readonly',
  console: 'readonly',
  performance: 'readonly',
  process: 'readonly',
  setImmediate: 'readonly',
  setInterval: 'readonly',
  setTimeout: 'readonly',
};

export default tseslint.config(
  {
    ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'scripts/audit/**', 'reports/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'scripts/**/*.{js,mjs,ts}',
      'examples/**/*.{js,mjs,ts}',
      'tests/**/*.ts',
      '*.config.{js,mjs,ts}',
    ],
    languageOptions: {
      globals: nodeGlobals,
      sourceType: 'module',
      ecmaVersion: 'latest',
    },
  },
  {
    // Identifiers inside page.evaluate callbacks run in the browser page.
    files: ['scripts/cross-engine.mjs'],
    languageOptions: {
      globals: { window: 'readonly' },
    },
  },
);
