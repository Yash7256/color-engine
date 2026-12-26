import { describe, expect, it } from 'vitest';
import { hexToOklch, oklchToHex } from '../../src/core/color-conversion';
import { hueDifference, rotateHue } from '../../src/core/hue';
import { generateAdaptiveHarmony } from '../../src/index';
import { generateAdaptivePalette } from '../../src/palette/index';
import { hexByte, mulberry32 } from '../../scripts/audit/audit-stage5-lib';

const TRIALS = 100_000;
const SEED = 0x5ec0da;
const HEX_RE = /^#[0-9A-F]{6}$/;

function seededPrimaries(trials: number): string[] {
  const rng = mulberry32(SEED);
  const primaries: string[] = [];
  for (let i = 0; i < trials; i += 1) {
    const r = Math.floor(rng() * 256);
    const g = Math.floor(rng() * 256);
    const b = Math.floor(rng() * 256);
    primaries.push(`#${hexByte(r)}${hexByte(g)}${hexByte(b)}`);
  }
  return primaries;
}

describe(`palette properties (${TRIALS.toLocaleString('en-US')} seeded primaries)`, () => {
  it('holds for every seeded primary', () => {
    for (const primary of seededPrimaries(TRIALS)) {
      const palette = generateAdaptivePalette({ primary });
      expect(palette.roles.primary).toEqual(generateAdaptiveHarmony({ primary }));

      const derivation = palette.roles.secondary.derivation;
      if (!derivation.mirrored) {
        const sign = derivation.direction === 'cw' ? 1 : -1;
        const residual = Math.abs(
          hueDifference(
            (derivation.intendedHue as number) - derivation.angle * sign,
            derivation.sourceHue,
          ),
        );
        expect(residual).toBeLessThanOrEqual(0.001);
      }
      expect(derivation.relativeSaturation).toBeGreaterThanOrEqual(0);
      expect(derivation.relativeSaturation).toBeLessThanOrEqual(1);

      for (const role of [palette.roles.primary, palette.roles.secondary]) {
        const values = Object.values(role.shades);
        expect(values).toHaveLength(11);
        expect(new Set(values).size).toBe(11);
        for (const value of values) {
          expect(value).toMatch(HEX_RE);
        }
      }

      const repeat = generateAdaptivePalette({ primary });
      expect(repeat).toEqual(palette);
      expect(repeat).not.toBe(palette);
      expect(Object.isFrozen(palette)).toBe(true);
      expect(Object.isFrozen(palette.roles.secondary)).toBe(true);
    }
  }, 600_000);

  it('rotating the primary hue by +40 degrees rotates intendedHue by +40', () => {
    const primaries = seededPrimaries(TRIALS).slice(0, 200);
    for (const primary of primaries) {
      const parsed = hexToOklch(primary);
      if (!parsed.ok) continue;
      let rotatedHex: string;
      try {
        rotatedHex = oklchToHex({
          l: parsed.value.l,
          c: parsed.value.c,
          h: rotateHue(parsed.value.h, 40),
        });
      } catch {
        continue;
      }
      const original = generateAdaptivePalette({ primary });
      const rotated = generateAdaptivePalette({ primary: rotatedHex });
      const originalIntended = original.roles.secondary.derivation.intendedHue;
      const rotatedIntended = rotated.roles.secondary.derivation.intendedHue;
      if (originalIntended === null || rotatedIntended === null) continue;
      const delta = hueDifference(originalIntended, rotatedIntended);
      expect(Math.abs(delta - 40)).toBeLessThanOrEqual(3);
    }
  }, 120_000);
});
