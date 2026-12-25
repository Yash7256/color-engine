/**
 * Stage 6 audit: 1,000,000 seeded malformed options trials.
 * Run: pnpm exec tsx scripts/audit/audit-stage6-malformed.ts
 */

import { createMalformedStats, MALFORMED_SEED, runMalformedTrial } from './audit-stage6-malformed-lib';
import { mulberry32 } from './audit-stage5-lib';

const TRIALS = 1_000_000;
const CHUNK = 25_000;

console.log('=== Stage 6 audit: malformed options (1,000,000 seeded trials) ===');
console.log(`Seed: 0x${MALFORMED_SEED.toString(16).toUpperCase()} (${MALFORMED_SEED})`);

const rng = mulberry32(MALFORMED_SEED);
const stats = createMalformedStats();
const start = performance.now();

for (let i = 0; i < TRIALS; i += 1) {
  const trial = runMalformedTrial(rng);
  stats.trials += 1;
  if (trial.ok) stats.valid += 1;
  else stats.colorEngineErrors += 1;
  if (trial.code !== null) {
    stats.codeCounts[trial.code] = (stats.codeCounts[trial.code] ?? 0) + 1;
  }
  if (trial.otherError) stats.otherErrors += 1;
  if (trial.shapeError) stats.shapeErrors += 1;
  if (trial.longEchoLeak) stats.longEchoLeaks += 1;
  if ((i + 1) % CHUNK === 0) {
    const elapsed = ((performance.now() - start) / 1000).toFixed(1);
    console.log(
      `  progress ${(i + 1).toLocaleString('en-US')}/${TRIALS.toLocaleString('en-US')} ` +
        `elapsed=${elapsed}s otherErrors=${stats.otherErrors} shapeErrors=${stats.shapeErrors} longEchoLeaks=${stats.longEchoLeaks}`,
    );
  }
}

console.log('\nResults:');
console.log(`  trials: ${stats.trials.toLocaleString('en-US')}`);
console.log(`  valid results: ${stats.valid.toLocaleString('en-US')}`);
console.log(`  ColorEngineError throws: ${stats.colorEngineErrors.toLocaleString('en-US')}`);
console.log(`  non-ColorEngineError throws: ${stats.otherErrors}`);
console.log(`  try-variant exceptions / shape errors: ${stats.shapeErrors}`);
console.log(`  >32-char input echoes: ${stats.longEchoLeaks}`);
console.log(`  error code counts: ${JSON.stringify(stats.codeCounts)}`);
console.log(`  elapsed: ${((performance.now() - start) / 1000).toFixed(2)}s`);
