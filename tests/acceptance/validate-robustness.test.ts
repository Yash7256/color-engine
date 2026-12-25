/**
 * Stage 5 fix verification: seeded malformed-input robustness for validateScale.
 *
 * Full 1,000,000-trial sweep: `pnpm exec tsx scripts/audit/audit-stage5-robustness.ts`.
 * This file runs a deterministic seeded 50,000-trial subset in Vitest.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry32 } from '../../scripts/audit/audit-stage5-lib';
import {
  accumulate,
  createStats,
  makeValidCasePool,
  runTrial,
} from '../../scripts/audit/audit-stage5-robustness-lib';

const SEED = 0x20b57e55;
const TRIALS = 50_000;

let stats: ReturnType<typeof createStats>;

beforeAll(() => {
  const rng = mulberry32(SEED);
  const pool = makeValidCasePool(128, SEED ^ 0x9e3779b9);
  stats = createStats();
  for (let i = 0; i < TRIALS; i += 1) {
    accumulate(stats, runTrial(rng, pool, i));
  }
});

describe('validateScale robustness (50,000 seeded malformed trials)', () => {
  it('never throws on malformed inputs', () => {
    expect(stats.exceptions).toBe(0);
  });

  it('always returns { ok, errors, warnings }', () => {
    expect(stats.shapeErrors).toBe(0);
  });

  it('never mutates any input', () => {
    expect(stats.mutations).toBe(0);
  });

  it('is deterministic', () => {
    expect(stats.nondeterministic).toBe(0);
  });

  it('returns ok=false with STRUCTURE_INVALID for every structurally malformed scale', () => {
    expect(stats.structureMisses).toBe(0);
  });
});
