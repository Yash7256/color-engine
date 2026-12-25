/**
 * Heavy tier (`pnpm test:heavy`, nightly): the 20,000-primary same-slot
 * stability sweep, moved out of the default test file so `pnpm test`
 * finishes in under 30 seconds. Same assertions, same seed.
 */
import { describe, expect, it } from 'vitest';
import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import { SHADES } from '../../src/adaptive-harmony/constants';
import { generateShades } from '../../src/adaptive-harmony/shade-generation';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';
import { oklabDistance } from '../../src/core/color-math';
import { parseHex } from '../../src/core/color-parser';

function mustParse(hex: string) {
  const result = parseHex(hex);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`parse failed for ${hex}`);
  }
  return result.value;
}

describe('shade-generation heavy stability sweep', () => {
  it(
    'stability guard: 20,000 random primaries, same-slot +/-1 channel steps',
    { timeout: 30000 },
    () => {
      // Seeded, loose thresholds to avoid flakes. Measures max-over-shades OKLab
      // distance between original and perturbed scale for same-slot perturbations.
      function mulberry32(seed: number): () => number {
        let t = seed >>> 0;
        return () => {
          t = (t + 0x6d2b79f5) >>> 0;
          let r = Math.imul(t ^ (t >>> 15), 1 | t);
          r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
          return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
      }
      const rnd = mulberry32(0xc0ffee);
      const distances: number[] = [];
      for (let i = 0; i < 20_000; i += 1) {
        const r = Math.floor(rnd() * 256);
        const g = Math.floor(rnd() * 256);
        const b = Math.floor(rnd() * 256);
        const hex =
          '#' + [r, g, b].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
        const parsed = mustParse(hex);
        const analysis = analyzePrimary(parsed);
        const slot = getShadePosition(analysis.oklch.l);
        const scale = generateShades(parsed, analysis, slot);
        const deltas: Array<[number, number, number]> = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ];
        for (const [dr, dg, db] of deltas) {
          const nr = r + dr;
          const ng = g + dg;
          const nb = b + db;
          if (nr < 0 || nr > 255 || ng < 0 || ng > 255 || nb < 0 || nb > 255) continue;
          const hex2 =
            '#' + [nr, ng, nb].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('');
          const p2 = mustParse(hex2);
          const a2 = analyzePrimary(p2);
          const slot2 = getShadePosition(a2.oklch.l);
          if (slot2 !== slot) continue;
          const scale2 = generateShades(p2, a2, slot2);
          let maxD = 0;
          for (const shade of SHADES) {
            const d = oklabDistance(scale[shade].oklch, scale2[shade].oklch);
            if (d > maxD) maxD = d;
          }
          distances.push(maxD);
        }
      }
      distances.sort((a, b) => a - b);
      const p99 =
        distances[Math.min(distances.length - 1, Math.floor(distances.length * 0.99))] ?? 0;
      const max = distances[distances.length - 1] ?? 0;
      expect(p99).toBeLessThanOrEqual(0.01);
      expect(max).toBeLessThanOrEqual(0.04);
    },
  );
});
