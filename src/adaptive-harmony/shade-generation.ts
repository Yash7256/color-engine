import { oklchToHex } from '../core/color-conversion';
import { fitChromaToGamut } from '../core/gamut-mapping';
import type { OKLCH, ParsedHex } from '../core/color-types';
import { adjustChroma } from './chroma-adjustment';
import { ANCHOR_LIGHTNESS, DARK_CHROMA_TRUST_HI, DARK_CHROMA_TRUST_LO, SHADES } from './constants';
import type { Shade } from './constants';
import type { PrimaryAnalysis } from './analyze-primary';
import { shadeHue } from './hue-shift';

export interface ShadeColor {
  hex: string;
  oklch: OKLCH;
}

export type ShadeScale = Record<Shade, ShadeColor>;

function smoothstep(x: number, lo: number, hi: number): number {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function darkChromaTrust(primaryL: number): number {
  return smoothstep(primaryL, DARK_CHROMA_TRUST_LO, DARK_CHROMA_TRUST_HI);
}

function computeLightness(primaryL: number, slot: Shade, shade: Shade, end: 50 | 950): number {
  const denominator = ANCHOR_LIGHTNESS[end] - ANCHOR_LIGHTNESS[slot];
  const k = (ANCHOR_LIGHTNESS[end] - primaryL) / denominator;
  return primaryL + (ANCHOR_LIGHTNESS[shade] - ANCHOR_LIGHTNESS[slot]) * k;
}

function anchorEntry(parsed: ParsedHex, analysis: PrimaryAnalysis): ShadeColor {
  return Object.freeze({
    hex: parsed.normalized,
    oklch: Object.freeze({ ...analysis.oklch }),
  });
}

function derivedEntry(
  primaryL: number,
  effectivePrimaryC: number,
  primaryH: number,
  isAchromatic: boolean,
  slot: Shade,
  shade: Shade,
  end: 50 | 950,
): ShadeColor {
  const l = computeLightness(primaryL, slot, shade, end);
  const c = adjustChroma(effectivePrimaryC, slot, shade, isAchromatic);
  const fitted = fitChromaToGamut({ l, c, h: shadeHue(primaryH, primaryL, shade) });
  return Object.freeze({
    hex: oklchToHex(fitted),
    oklch: Object.freeze(fitted),
  });
}

/**
 * Generate a complete 11-shade scale from a primary color and its analysis.
 *
 * Contract: the primary slot reproduces the exact input HEX (by identity, not
 * by recomputation). Lightness is a piecewise linear rescale of the fixed
 * anchor table. Chroma is a ratio of the primary chroma with a 1.5 cap, then
 * clamped to the sRGB gamut by reducing chroma only. Hue is preserved
 * (achromatic colors use the primary's hue and produce chroma 0).
 *
 * Dark-end stability: derived-shade chroma uses C_eff = C_primary * trust(L_primary),
 * where trust is a smoothstep over [DARK_CHROMA_TRUST_LO, DARK_CHROMA_TRUST_HI].
 * This damps noisy chroma for very dark primaries (Spike C) without touching the
 * slot's exact HEX/OKLCH and without affecting primaries with L >= DARK_CHROMA_TRUST_HI.
 */
export function generateShades(
  parsed: ParsedHex,
  analysis: PrimaryAnalysis,
  slot: Shade,
): ShadeScale {
  const scale = {} as ShadeScale;
  const primaryL = analysis.oklch.l;
  const primaryC = analysis.oklch.c;
  const primaryH = analysis.oklch.h;
  const effectivePrimaryC = primaryC * darkChromaTrust(primaryL);

  // Two explicit loops (lighter end, then darker end) so the direction is
  // structural rather than a `shade < slot` comparison (avoids an equivalent
  // Stryker mutant and keeps the piecewise endpoints obvious).
  for (const shade of SHADES) {
    if (shade >= slot) break;
    scale[shade] = derivedEntry(
      primaryL,
      effectivePrimaryC,
      primaryH,
      analysis.isAchromatic,
      slot,
      shade,
      50,
    );
  }

  scale[slot] = anchorEntry(parsed, analysis);

  for (const shade of SHADES) {
    if (shade <= slot) continue;
    scale[shade] = derivedEntry(
      primaryL,
      effectivePrimaryC,
      primaryH,
      analysis.isAchromatic,
      slot,
      shade,
      950,
    );
  }

  return Object.freeze(scale);
}
