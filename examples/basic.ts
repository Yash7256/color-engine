/**
 * Basic example: generate an adaptive harmony scale from a primary hex color.
 * Run with `pnpm examples`.
 */

import assert from 'node:assert/strict';
import { ALGORITHM_VERSION, generateAdaptiveHarmony, SHADES } from '../src/index';

const primary = '#6750A4';
const result = generateAdaptiveHarmony({ primary });

assert.equal(result.mode, 'adaptive-harmony');
assert.equal(result.metadata.colorSpace, 'OKLCH');
assert.equal(result.metadata.algorithmVersion, ALGORITHM_VERSION);
assert.equal(result.primary.input, primary);
assert.equal(result.primary.normalized, primary);
assert.equal(result.primary.assignedShade, 700);
assert.deepEqual(Object.keys(result.shades).map(Number), [...SHADES]);
assert.equal(result.shades[result.primary.assignedShade], primary);
assert.equal(result.shades[50], '#F5F3FF');
assert.equal(result.shades[500], '#9D85E7');
assert.equal(result.shades[950], '#14082D');

console.log(
  `Generated ${SHADES.length} shades for ${primary} (assigned shade ${result.primary.assignedShade}):`,
);
for (const shade of SHADES) {
  console.log(`  ${String(shade).padStart(3)}: ${result.shades[shade]}`);
}
console.log(`Warnings: ${result.metadata.warnings.length}`);
