/**
 * Stage 5 audit item 2: 1M seeded malformed-input robustness sweep for validateScale.
 * Report only: never modifies src/.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-robustness.ts
 */

import { mulberry32 } from './audit-stage5-lib.ts';
import {
  accumulate,
  createStats,
  makeValidCasePool,
  runTrial,
} from './audit-stage5-robustness-lib.ts';

const SEED = 0x20b57e55;
const COUNT = 1_000_000;
const rng = mulberry32(SEED);
const pool = makeValidCasePool(256, SEED ^ 0x9e3779b9);
const stats = createStats();
const startMs = performance.now();

console.log('=== Stage 5 audit item 2: validateScale robustness (1,000,000 seeded malformed trials) ===');
console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED}), valid-case pool: ${pool.length}`);

for (let index = 0; index < COUNT; index += 1) {
  accumulate(stats, runTrial(rng, pool, index));
  if ((index + 1) % 100_000 === 0) {
    const elapsed = ((performance.now() - startMs) / 1000).toFixed(1);
    console.log(
      `  progress ${(index + 1).toLocaleString('en-US')}/${COUNT.toLocaleString('en-US')} ` +
        `elapsed=${elapsed}s exceptions=${stats.exceptions} shapeErrors=${stats.shapeErrors} ` +
        `mutations=${stats.mutations} nondeterministic=${stats.nondeterministic} ` +
        `structureMisses=${stats.structureMisses}`,
    );
  }
}

function printKinds(label: string, map: Map<string, number>): void {
  console.log(`\n${label}:`);
  for (const [kind, count] of [...map].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${kind.padEnd(18)} ${count.toLocaleString('en-US')}`);
  }
}

console.log('\n=== Totals ===');
console.log(`Trials: ${stats.iterations.toLocaleString('en-US')}`);
console.log(`Structurally malformed scale trials: ${stats.structuralScaleCases.toLocaleString('en-US')}`);
console.log(`Exceptions thrown by validateScale: ${stats.exceptions.toLocaleString('en-US')}`);
console.log(`Shape violations (not {ok, errors, warnings}): ${stats.shapeErrors.toLocaleString('en-US')}`);
console.log(`Input mutations detected: ${stats.mutations.toLocaleString('en-US')}`);
console.log(`Non-deterministic results: ${stats.nondeterministic.toLocaleString('en-US')}`);
console.log(`Malformed scales without STRUCTURE_INVALID: ${stats.structureMisses.toLocaleString('en-US')}`);

printKinds('Malformed scale kinds', stats.scaleKinds);
printKinds('Malformed parsed kinds', stats.parsedKinds);
printKinds('Malformed analysis kinds', stats.analysisKinds);
printKinds('Malformed slot kinds', stats.slotKinds);

const exceptionBreakdown = new Map<string, number>();
const exceptionExamples = new Map<string, string>();
for (const example of stats.examples) {
  if (example.exception === undefined) continue;
  const args = [
    example.scaleKind ? `scale:${example.scaleKind}` : 'scale:valid',
    example.parsedKind ? `parsed:${example.parsedKind}` : 'parsed:valid',
    example.analysisKind ? `analysis:${example.analysisKind}` : 'analysis:valid',
    example.slotKind ? `slot:${example.slotKind}` : 'slot:valid',
  ].join(' | ');
  const key = `${args} => ${example.exception}`;
  exceptionBreakdown.set(key, (exceptionBreakdown.get(key) ?? 0) + 1);
  if (!exceptionExamples.has(key)) {
    exceptionExamples.set(key, `primary=${example.primary} slot=${example.slot}`);
  }
}
console.log('\n=== Exception breakdown (top 40) ===');
for (const [key, count] of [...exceptionBreakdown].sort((a, b) => b[1] - a[1]).slice(0, 40)) {
  console.log(`  ${String(count).padStart(7)} x ${key} (e.g. ${exceptionExamples.get(key)})`);
}

console.log('\n=== First 10 exception examples ===');
for (const example of stats.examples.filter((e) => e.exception !== undefined).slice(0, 10)) {
  console.log(
    `  primary=${example.primary} slot=${example.slot} scale=${example.scaleKind ?? 'valid'} ` +
      `parsed=${example.parsedKind ?? 'valid'} analysis=${example.analysisKind ?? 'valid'} ` +
      `slotArg=${example.slotKind ?? 'valid'} => ${example.exception}`,
  );
}

console.log(`\nTotal time: ${((performance.now() - startMs) / 1000).toFixed(2)}s`);
