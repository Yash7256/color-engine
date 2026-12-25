import { writeFileSync } from 'node:fs';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment.ts';
import {
  ANCHOR_LIGHTNESS,
  DARK_CHROMA_TRUST_HI,
  DARK_CHROMA_TRUST_LO,
} from '../../src/adaptive-harmony/constants.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { isLinearRgbInGamut, oklabToLinearRgb, oklchToOklab } from '../../src/core/color-conversion.ts';
import { parseHex } from '../../src/core/color-parser.ts';
import type { OKLCH } from '../../src/core/color-types.ts';

function darkChromaTrust(primaryL: number): number {
  const t = Math.min(1, Math.max(0, (primaryL - DARK_CHROMA_TRUST_LO) / (DARK_CHROMA_TRUST_HI - DARK_CHROMA_TRUST_LO)));
  return t * t * (3 - 2 * t);
}

interface Case {
  hex: string;
  slot: number;
  shade: number;
  intendedC: number;
  oldFinalC: number;
}

const HEX = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');

/** Faithful model of the pre-fix strict binary-search fit (24 iterations). */
function oldMaxChromaAt(l: number, h: number): number {
  if (l <= 0 || l >= 1) return 0;
  let low = 0;
  let high = 0.5;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const mid = (low + high) / 2;
    const linear = oklabToLinearRgb(oklchToOklab({ l, c: mid, h }));
    if (isLinearRgbInGamut(linear)) low = mid;
    else high = mid;
  }
  return low;
}

function oldStrictInGamut(color: OKLCH): boolean {
  return isLinearRgbInGamut(oklabToLinearRgb(oklchToOklab(color)));
}

const cases: Case[] = [];
outer: for (let r = 0; r <= 255; r += 1) {
  for (let g = 0; g <= 255; g += 1) {
    for (let b = 0; b <= 255; b += 1) {
      const hex = `#${HEX(r)}${HEX(g)}${HEX(b)}`;
      const parsedResult = parseHex(hex);
      if (!parsedResult.ok) continue;
      const parsed = parsedResult.value;
      const analysis = analyzePrimary(parsed);
      const slot = getShadePosition(analysis.oklch.l);

      for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const) {
        if (shade === slot) continue;
        const end = shade < slot ? 50 : 950;
        const denominator = ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot];
        const k = (ANCHOR_LIGHTNESS[end] - analysis.oklch.l) / denominator;
        const l = analysis.oklch.l + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k;
        const intendedC = adjustChroma(analysis.oklch.c * darkChromaTrust(analysis.oklch.l), slot, shade, analysis.isAchromatic);
        const input = { l, c: intendedC, h: analysis.oklch.h };
        if (oldStrictInGamut(input)) continue;
        // The old fit returned maxChromaAt directly for out-of-gamut inputs;
        // on non-convex slices that could exceed the intended chroma.
        const oldFinalC = oldMaxChromaAt(l, analysis.oklch.h);
        if (oldFinalC > intendedC + 1e-12) {
          cases.push({ hex, slot, shade, intendedC, oldFinalC });
          if (cases.length === 50) break outer;
        }
      }
    }
  }
}

writeFileSync(
  new URL('../../tests/acceptance/chroma-increase-cases.json', import.meta.url),
  `${JSON.stringify({ generatedBy: 'scripts/audit/audit-stage4-chroma-increase-cases.ts', cases }, null, 2)}\n`,
);
console.log(`Wrote ${cases.length} cases; first=${cases[0]?.hex} last=${cases.at(-1)?.hex}`);
