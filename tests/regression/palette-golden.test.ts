/**
 * Golden regression for the public palette output.
 *
 * Any difference in generated palette roles, derivation, or warnings fails
 * this test. For an intentional palette change, bump PALETTE_VERSION and
 * regenerate with `pnpm exec tsx scripts/update-palette-golden.ts`.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTE_CONSTANTS } from '../../src/palette/constants';
import { generateAdaptivePalette } from '../../src/palette/index';
import type { AdaptivePalette } from '../../src/palette/types';

const HINT =
  'Palette output changed. If intended, bump PALETTE_VERSION and run scripts/update-palette-golden.ts.';

interface GoldenFixture {
  input: string;
  result: AdaptivePalette;
}

interface GoldenFile {
  paletteVersion: string;
  fixtureCount: number;
  fixtures: GoldenFixture[];
}

const golden: GoldenFile = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'palette-golden.json'), 'utf8'),
) as GoldenFile;

describe('palette golden regression', () => {
  it('matches the stored PALETTE_VERSION', () => {
    expect(golden.paletteVersion, HINT).toBe(PALETTE_CONSTANTS.PALETTE_VERSION);
    expect(golden.fixtureCount, HINT).toBe(golden.fixtures.length);
    expect(golden.fixtures.length, HINT).toBe(100);
  });

  for (const fixture of golden.fixtures) {
    it(`matches stored output for ${fixture.input}`, () => {
      expect(generateAdaptivePalette({ primary: fixture.input }), HINT).toEqual(fixture.result);
    });
  }
});
