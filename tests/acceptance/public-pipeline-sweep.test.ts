/**
 * Stage 6 sweep: public API over every 3rd RGB value (86^3 = 636,056 colors)
 * equals the internal parse -> analyze -> position -> generate -> validate pipeline.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { ALGORITHM_VERSION, generateAdaptiveHarmony } from '../../src/index';
import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import { SHADES } from '../../src/adaptive-harmony/constants';
import { generateShades } from '../../src/adaptive-harmony/shade-generation';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';
import { validateScale } from '../../src/adaptive-harmony/validate-scale';
import { parseHex } from '../../src/core/color-parser';
import { hexByte } from '../../scripts/audit/audit-stage5-lib';

const STEP = 3;
const EXPECTED_COUNT = Math.ceil(256 / STEP) ** 3; // 86^3 = 636,056

interface Stats {
  count: number;
  exceptions: number;
  validationFailures: number;
  mismatches: number;
  firstMismatch: string;
}

let stats: Stats;

beforeAll(() => {
  stats = { count: 0, exceptions: 0, validationFailures: 0, mismatches: 0, firstMismatch: '' };
  for (let r = 0; r < 256; r += STEP) {
    for (let g = 0; g < 256; g += STEP) {
      for (let b = 0; b < 256; b += STEP) {
        const hex = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
        stats.count += 1;
        try {
          const parsed = parseHex(hex);
          if (!parsed.ok) {
            stats.mismatches += 1;
            continue;
          }
          const analysis = analyzePrimary(parsed.value);
          const slot = getShadePosition(analysis.oklch.l);
          const scale = generateShades(parsed.value, analysis, slot);
          const validation = validateScale(scale, parsed.value, analysis, slot);
          if (!validation.ok) {
            stats.validationFailures += 1;
          }
          const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;
          const roundedHue = Math.round(analysis.oklch.h * 1e4) / 1e4;
          const expected = {
            mode: 'adaptive-harmony',
            primary: {
              input: parsed.value.input,
              normalized: parsed.value.normalized,
              assignedShade: slot,
              oklch: {
                l: round6(analysis.oklch.l),
                c: round6(analysis.oklch.c),
                h: roundedHue >= 360 ? 0 : roundedHue,
              },
              isAchromatic: analysis.isAchromatic,
            },
            shades: Object.fromEntries(SHADES.map((shade) => [shade, scale[shade].hex])),
            metadata: {
              colorSpace: 'OKLCH',
              algorithmVersion: ALGORITHM_VERSION,
              warnings: validation.warnings.map((warning) => {
                const mapped: Record<string, unknown> = {
                  code: warning.code,
                  shade: warning.shade ?? null,
                  message: warning.message,
                };
                if (warning.value !== undefined) {
                  mapped['value'] = round6(warning.value);
                }
                if (warning.limit !== undefined) {
                  mapped['limit'] = warning.limit;
                }
                if (warning.shades !== undefined) {
                  mapped['shades'] = [...warning.shades];
                }
                return mapped;
              }),
            },
          };
          const actual = generateAdaptiveHarmony({ primary: hex });
          if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            stats.mismatches += 1;
            if (stats.firstMismatch === '') {
              stats.firstMismatch = `${hex}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`;
            }
          }
        } catch {
          stats.exceptions += 1;
        }
      }
    }
  }
}, 240_000);

describe(`public API vs internal pipeline (${EXPECTED_COUNT.toLocaleString('en-US')} colors)`, () => {
  it('visits every 3rd RGB value', () => expect(stats.count).toBe(EXPECTED_COUNT));
  it('never throws', () => expect(stats.exceptions).toBe(0));
  it('validates every generated scale', () => expect(stats.validationFailures).toBe(0));
  it('matches the internal pipeline output exactly', () => {
    expect(stats.firstMismatch).toBe('');
    expect(stats.mismatches).toBe(0);
  });
});
