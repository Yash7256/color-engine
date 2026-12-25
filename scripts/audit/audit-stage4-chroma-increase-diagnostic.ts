import { converter } from 'culori';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary.ts';
import { adjustChroma } from '../../src/adaptive-harmony/chroma-adjustment.ts';
import {
  ANCHOR_LIGHTNESS,
  DARK_CHROMA_TRUST_HI,
  DARK_CHROMA_TRUST_LO,
} from '../../src/adaptive-harmony/constants.ts';
import { generateShades } from '../../src/adaptive-harmony/shade-generation.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { isLinearRgbInGamut, oklabToLinearRgb, oklchToOklab } from '../../src/core/color-conversion.ts';
import { isInGamut, maxChromaAt } from '../../src/core/gamut-mapping.ts';
import { parseHex } from '../../src/core/color-parser.ts';

function darkChromaTrust(primaryL: number): number {
  const t = Math.min(1, Math.max(0, (primaryL - DARK_CHROMA_TRUST_LO) / (DARK_CHROMA_TRUST_HI - DARK_CHROMA_TRUST_LO)));
  return t * t * (3 - 2 * t);
}

const toLrgb = converter('lrgb') as (color: unknown) => { r?: number; g?: number; b?: number } | undefined;

function referenceInGamut(l: number, c: number, h: number): boolean {
  const rgb = toLrgb({ mode: 'oklch', l, c, h });
  if (rgb === undefined) return false;
  const { r, g, b } = rgb;
  return (
    typeof r === 'number' &&
    typeof g === 'number' &&
    typeof b === 'number' &&
    r >= -1e-12 && r <= 1 + 1e-12 &&
    g >= -1e-12 && g <= 1 + 1e-12 &&
    b >= -1e-12 && b <= 1 + 1e-12
  );
}

function referenceFirstBoundary(l: number, h: number): number {
  const step = 1e-5;
  let lastInside = 0;
  for (let index = 1; index <= 50_000; index += 1) {
    const c = index * step;
    if (referenceInGamut(l, c, h)) {
      lastInside = c;
      continue;
    }
    let low = lastInside;
    let high = c;
    for (let iteration = 0; iteration < 40; iteration += 1) {
      const mid = (low + high) / 2;
      if (referenceInGamut(l, mid, h)) low = mid;
      else high = mid;
    }
    return low;
  }
  return 0.5;
}

const hex = '#00024E';
const shade = 900 as const;
const parsedResult = parseHex(hex);
if (!parsedResult.ok) throw new Error(parsedResult.error.message);
const parsed = parsedResult.value;
const analysis = analyzePrimary(parsed);
const slot = getShadePosition(analysis.oklch.l);
const scale = generateShades(parsed, analysis, slot);

const end = shade < slot ? 50 : 950;
const denominator = ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot];
const k = (ANCHOR_LIGHTNESS[end] - analysis.oklch.l) / denominator;
const l = analysis.oklch.l + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k;
const intended = adjustChroma(analysis.oklch.c * darkChromaTrust(analysis.oklch.l), slot, shade, analysis.isAchromatic);
const input = { l, c: intended, h: analysis.oklch.h };

console.log(`hex=${hex} slot=${slot} shade=${shade}`);
console.log(`analysis: L=${analysis.oklch.l} C=${analysis.oklch.c} H=${analysis.oklch.h} achromatic=${analysis.isAchromatic}`);
console.log(`computed L=${l}`);
console.log(`intended C=${intended}`);
console.log(`fit input in gamut=${isInGamut(input)}`);
console.log(`scale entry: ${JSON.stringify(scale[shade])}`);
console.log(`slot entry:  ${JSON.stringify(scale[slot])}`);
console.log(`computed intended - scale C=${intended - scale[shade].oklch.c}`);
console.log(`chroma increase count=${scale[shade].oklch.c > intended ? 1 : 0}`);
console.log(`scale output in gamut=${isInGamut(scale[shade].oklch)}`);
console.log(`maxChromaAt(L,h)=${maxChromaAt(l, analysis.oklch.h)}`);
console.log(`Independent culori first in-gamut boundary=${referenceFirstBoundary(l, analysis.oklch.h)}`);

let previousInside = true;
const intervals: string[] = [];
for (let index = 1; index <= 5000; index += 1) {
  const c = index * 1e-4;
  const inside = referenceInGamut(l, c, analysis.oklch.h);
  if (inside !== previousInside) {
    intervals.push(`${inside ? 'enter' : 'exit'} at Câ‰ˆ${c.toFixed(4)}`);
    previousInside = inside;
  }
}
console.log(`Culori gamut intervals along 0..0.5: ${intervals.join(', ')}`);

function channels(chroma: number): { r: number; g: number; b: number } {
  return oklabToLinearRgb(oklchToOklab({ l, c: chroma, h: analysis.oklch.h }));
}
for (const chroma of [intended - 1e-6, intended, intended + 1e-6, scale[shade].oklch.c]) {
  const rgb = channels(chroma);
  console.log(
    `C=${chroma.toFixed(12)} strict=${isLinearRgbInGamut(rgb)} ` +
      `rgb=(${rgb.r.toExponential(6)}, ${rgb.g.toExponential(6)}, ${rgb.b.toExponential(6)})`,
  );
}
