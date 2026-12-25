/**
 * Stage 6 malformed-options robustness (deterministic 50,000-trial Vitest subset).
 * Full 1,000,000-trial sweep: `pnpm exec tsx scripts/audit/audit-stage6-malformed.ts`.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { runMalformedSweep } from '../../scripts/audit/audit-stage6-malformed-lib';

const TRIALS = 50_000;
let stats: ReturnType<typeof runMalformedSweep>;

beforeAll(() => {
  stats = runMalformedSweep(TRIALS);
}, 60_000);

describe(`malformed options robustness (${TRIALS.toLocaleString('en-US')} seeded trials)`, () => {
  it('only ever throws ColorEngineError', () => {
    expect(stats.otherErrors).toBe(0);
    expect(stats.colorEngineErrors).toBeGreaterThan(0);
  });
  it('never throws from tryGenerateAdaptiveHarmony', () => {
    expect(stats.shapeErrors).toBe(0);
  });
  it('never echoes more than 32 characters of input', () => {
    expect(stats.longEchoLeaks).toBe(0);
  });
});
