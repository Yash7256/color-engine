/**
 * Error-handling example: catching ColorEngineError and using the non-throwing
 * tryGenerateAdaptiveHarmony variant. Run with `pnpm examples`.
 */

import assert from 'node:assert/strict';
import {
  ColorEngineError,
  generateAdaptiveHarmony,
  tryGenerateAdaptiveHarmony,
} from '../src/index';

try {
  generateAdaptiveHarmony({ primary: '6750A4', extra: true });
  throw new Error('Expected INVALID_OPTIONS');
} catch (error) {
  assert.ok(error instanceof ColorEngineError);
  assert.equal(error.code, 'INVALID_OPTIONS');
  console.log(`Caught ${error.code}: ${error.message}`);
}

try {
  generateAdaptiveHarmony({ primary: '6750A4' });
  throw new Error('Expected INVALID_PRIMARY');
} catch (error) {
  assert.ok(error instanceof ColorEngineError);
  assert.equal(error.code, 'INVALID_PRIMARY');
  assert.equal(error.parseCode, 'MISSING_HASH');
  console.log(`Caught ${error.code} (${error.parseCode}): ${error.message}`);
}

const failed = tryGenerateAdaptiveHarmony({ primary: '' });
assert.equal(failed.ok, false);
if (!failed.ok) {
  assert.ok(failed.error instanceof ColorEngineError);
  assert.equal(failed.error.code, 'INVALID_PRIMARY');
  assert.equal(failed.error.parseCode, 'EMPTY_INPUT');
  console.log(`Non-throwing result: ${failed.error.code} (${failed.error.parseCode})`);
}

const succeeded = tryGenerateAdaptiveHarmony({ primary: '#f60' });
assert.equal(succeeded.ok, true);
if (succeeded.ok) {
  assert.equal(succeeded.value.shades[succeeded.value.primary.assignedShade], '#FF6600');
  console.log(
    `Non-throwing result: ${succeeded.value.primary.normalized} -> ${succeeded.value.shades[500]}`,
  );
}
