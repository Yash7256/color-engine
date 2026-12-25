import { describe, expect, it } from 'vitest';

import { CHROMA_WEIGHTS, SHADES } from '../../src/adaptive-harmony/constants';

describe('adaptive-harmony constants', () => {
  it('freezes CHROMA_WEIGHTS and rejects mutation', () => {
    expect(Object.isFrozen(CHROMA_WEIGHTS)).toBe(true);
    const snapshot = JSON.stringify(CHROMA_WEIGHTS);
    const weights = CHROMA_WEIGHTS as Record<number, number>;

    expect(() => {
      weights[50] = 999;
    }).toThrow(TypeError);
    expect(JSON.stringify(CHROMA_WEIGHTS)).toBe(snapshot);

    expect(Reflect.set(weights, 500, 999)).toBe(false);
    expect(JSON.stringify(CHROMA_WEIGHTS)).toBe(snapshot);
  });

  it('keeps the documented weight values', () => {
    expect(SHADES.map((shade) => CHROMA_WEIGHTS[shade])).toEqual([
      0.15, 0.3, 0.5, 0.7, 0.88, 1, 1, 0.92, 0.8, 0.65, 0.5,
    ]);
  });
});
