/**
 * Regenerate `tests/regression/golden.json` from the current public API.
 *
 * Run after any intentional algorithm change (and bump ALGORITHM_VERSION first):
 *   pnpm golden:update
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { format } from 'prettier';
import { ALGORITHM_VERSION, generateAdaptiveHarmony } from '../src/index';
import { GOLDEN_FIXTURES } from './stage6-fixtures';

const OUTPUT = resolve(import.meta.dirname, '../tests/regression/golden.json');

const fixtures = GOLDEN_FIXTURES.map((input) => ({
  input,
  result: generateAdaptiveHarmony({ primary: input }),
}));

const payload = {
  algorithmVersion: ALGORITHM_VERSION,
  fixtureCount: fixtures.length,
  fixtures,
};

mkdirSync(dirname(OUTPUT), { recursive: true });
// Format with Prettier so the regenerated file passes `pnpm format:check`.
const formatted = await format(`${JSON.stringify(payload, null, 2)}\n`, { parser: 'json' });
writeFileSync(OUTPUT, formatted, 'utf8');
console.log(
  `Updated ${OUTPUT}: ${fixtures.length} fixtures for ALGORITHM_VERSION=${ALGORITHM_VERSION}.`,
);
