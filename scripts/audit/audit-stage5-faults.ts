/**
 * Stage 5 fix verification: full fault-injection matrix against validateScale.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-faults.ts
 */

import { readFileSync } from 'node:fs';

import { ANCHOR_LIGHTNESS, SHADES } from '../../src/adaptive-harmony/constants';
import { ALL_CODES, runFaultMatrix } from '../stage5-fault-harness';
import type { FaultRecord } from '../stage5-fault-harness';

const SEED = 0x5a9e5a9e;
const COUNT = 2000;
const raw = JSON.parse(readFileSync('tests/acceptance/stage4-fixtures.json', 'utf8')) as {
  fixtures: Array<{ primary: string }>;
};
const fixtures = raw.fixtures.map((f) => f.primary);

console.log('=== Stage 5 fault injection matrix ===');
console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED}); ${COUNT} valid scales (9 fixtures + ${COUNT - 9} seeded random, balanced per slot).`);
console.log(`Anchor lightness endpoints: 50=${ANCHOR_LIGHTNESS[50]}, 950=${ANCHOR_LIGHTNESS[950]}`);
const startMs = performance.now();
const { rows, records } = runFaultMatrix(SEED, COUNT, fixtures);
console.log(`Injected ${records.length.toLocaleString('en-US')} corruptions in ${((performance.now() - startMs) / 1000).toFixed(2)}s.`);

console.log('\n=== Detection matrix (corruption x check code, counts of NEW issues vs baseline) ===');
console.log(
  'corruption'.padEnd(48) +
    'n'.padStart(5) +
    ' ' +
    ALL_CODES.map((c) => c.slice(0, 6).padStart(7)).join(' ') +
    '  expHit  anyErr  missed  spurious  expected=[...]',
);
for (const row of rows) {
  console.log(
    row.name.padEnd(48) +
      String(row.applicable).padStart(5) +
      ' ' +
      ALL_CODES.map((c) => String(row.matrix.get(c) ?? 0).padStart(7)).join(' ') +
      `  ${String(row.expectedHit).padStart(6)}  ${String(row.anyError).padStart(6)}` +
      `  ${String(row.missed).padStart(6)}  ${String(row.spurious).padStart(7)}` +
      `  expected=[${row.expected.join(',')}]`,
  );
}

function examples(filter: (r: FaultRecord) => boolean, limit = 5): string[] {
  return records.filter(filter).slice(0, limit).map((r) =>
    `${r.primary} slot=${r.slot} base=[${r.baselineCodes.join(',') || 'none'}] new=[${r.newCodes.join(',') || 'none'}] ` +
      `missed=[${r.missed.join(',')}] spurious=[${r.spurious.join(',')}]`,
  );
}

const totalMissed = rows.reduce((sum, row) => sum + row.missed, 0);
const totalSpurious = rows.reduce((sum, row) => sum + row.spurious, 0);
console.log('\n=== False negatives (expected check code not newly emitted) ===');
for (const row of rows) {
  if (row.missed === 0) continue;
  console.log(`  ${row.name}: ${row.missed}/${row.applicable} (expected: ${row.expected.join(',')})`);
  for (const example of examples((r) => r.corruption === row.name && r.missed.length > 0)) {
    console.log(`    e.g. ${example}`);
  }
}
console.log(`Total cases with missed expected code: ${totalMissed}`);

console.log('\n=== False positives (new code outside expected + documented secondary codes) ===');
for (const row of rows) {
  if (row.spurious === 0) continue;
  console.log(`  ${row.name}: ${row.spurious}/${row.applicable}`);
  for (const example of examples((r) => r.corruption === row.name && r.spurious.length > 0)) {
    console.log(`    e.g. ${example}`);
  }
}
console.log(`Total cases with any spurious code: ${totalSpurious}`);

console.log(`\nShade keys: ${SHADES.join(', ')}`);
console.log(`\nTotal time: ${((performance.now() - startMs) / 1000).toFixed(2)}s`);
if (totalMissed > 0 || totalSpurious > 0) process.exitCode = 1;
