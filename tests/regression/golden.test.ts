/**
 * Golden regression for the public algorithm output.
 *
 * Any difference in generated shades, primary analysis, assigned slot, or
 * warnings fails this test. For an intentional algorithm change, bump
 * ALGORITHM_VERSION and regenerate with `pnpm golden:update`
 * (scripts/update-golden.ts).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALGORITHM_VERSION, generateAdaptiveHarmony } from '../../src/index';
import type { AdaptiveHarmonyResult } from '../../src/index';

const HINT =
  'Golden output changed. Bump ALGORITHM_VERSION and regenerate via scripts/update-golden.ts.';

interface GoldenFixture {
  input: string;
  result: AdaptiveHarmonyResult;
}

interface GoldenFile {
  algorithmVersion: string;
  fixtureCount: number;
  fixtures: GoldenFixture[];
}

const golden: GoldenFile = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'golden.json'), 'utf8'),
) as GoldenFile;

describe('golden regression', () => {
  it('matches the stored ALGORITHM_VERSION', () => {
    expect(golden.algorithmVersion, HINT).toBe(ALGORITHM_VERSION);
    expect(golden.fixtureCount, HINT).toBe(golden.fixtures.length);
    expect(golden.fixtures.length, HINT).toBeGreaterThanOrEqual(60);
  });

  for (const fixture of golden.fixtures) {
    it(`matches stored output for ${fixture.input}`, () => {
      expect(generateAdaptiveHarmony({ primary: fixture.input }), HINT).toEqual(fixture.result);
    });
  }
});
