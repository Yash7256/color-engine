import { describe, expect, it } from 'vitest';
import { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony } from '../../src/index';

describe('slot option', () => {
  it('pins the primary to the requested shade', () => {
    const result = generateAdaptiveHarmony({ primary: '#02FD17', slot: 300 });
    expect(result.primary.assignedShade).toBe(300);
    expect(result.shades[300]).toBe('#02FD17');
  });

  it('gives the same result when slot equals the automatic one', () => {
    expect(generateAdaptiveHarmony({ primary: '#3B82F6', slot: 600 })).toEqual(
      generateAdaptiveHarmony({ primary: '#3B82F6' }),
    );
  });

  it.each([0, 550, '500', null, undefined])('rejects slot %s', (slot) => {
    const outcome = tryGenerateAdaptiveHarmony({ primary: '#3B82F6', slot });
    expect(!outcome.ok && outcome.error.code).toBe('INVALID_OPTIONS');
  });

  it('returns an error when the pinned slot is impossible', () => {
    const outcome = tryGenerateAdaptiveHarmony({ primary: '#FFFFFF', slot: 950 });
    expect(!outcome.ok && outcome.error.code).toBe('SCALE_VALIDATION_FAILED');
  });
});
