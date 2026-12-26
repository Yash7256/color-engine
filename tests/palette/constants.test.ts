import { describe, expect, it } from 'vitest';
import { PALETTE_CONSTANTS } from '../../src/palette/constants';

describe('PALETTE_CONSTANTS', () => {
  it('has exactly the specified keys and values', () => {
    expect(PALETTE_CONSTANTS).toEqual({
      ANALOGOUS_ANGLE_DEFAULT: 30,
      ANALOGOUS_ANGLE_MIN: 15,
      ANALOGOUS_ANGLE_MAX: 60,
      DEFAULT_DIRECTION: 'cw',
      REF_LIGHTNESS_MIN: 0.35,
      REF_LIGHTNESS_MAX: 0.8,
      SECONDARY_LIGHTNESS_MIN: 0.45,
      SECONDARY_LIGHTNESS_MAX: 0.75,
      SECONDARY_SAT_FACTOR: 0.9,
      SAT_MIN: 0.1,
      SAT_MAX: 0.92,
      ACHROMATIC_REL_SAT: 0.02,
      MIN_ROLE_DISTANCE: 0.04,
      HUE_TOLERANCE_MIN_DEG: 2,
      HUE_TOLERANCE_CHROMA_K: 0.25,
      MAX_CLIP_RATIO: 0.85,
      PALETTE_VERSION: '1.0.0',
    });
  });

  it('is frozen', () => {
    expect(Object.isFrozen(PALETTE_CONSTANTS)).toBe(true);
  });

  it('throws TypeError when assigned to', () => {
    const mutable = PALETTE_CONSTANTS as unknown as Record<string, unknown>;
    expect(() => {
      mutable['ANALOGOUS_ANGLE_DEFAULT'] = 99;
    }).toThrowError(TypeError);
  });
});
