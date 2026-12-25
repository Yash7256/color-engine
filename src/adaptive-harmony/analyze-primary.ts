import {
  isLinearRgbInGamut,
  linearRgbToOklab,
  oklabToOklch,
  srgbToLinear,
} from '../core/color-conversion';
import { isAchromatic } from '../core/color-math';
import type { OKLCH, ParsedHex, Rgb255 } from '../core/color-types';

/** Read-only view of a parsed hex accepted by `analyzePrimary`. */
export type ReadonlyParsedHex = Readonly<Omit<ParsedHex, 'rgb'>> & {
  readonly rgb: Readonly<Rgb255>;
};

export interface PrimaryAnalysis {
  oklch: OKLCH;
  isAchromatic: boolean;
  inGamut: boolean;
  rgb: Rgb255;
}

/** Analyze a primary color without retaining any caller-owned object. */
export function analyzePrimary(parsed: ReadonlyParsedHex): PrimaryAnalysis {
  const linear = srgbToLinear(parsed.rgb);
  const oklch = oklabToOklch(linearRgbToOklab(linear));

  return {
    oklch,
    isAchromatic: isAchromatic(oklch.c),
    inGamut: isLinearRgbInGamut(linear),
    rgb: { r: parsed.rgb.r, g: parsed.rgb.g, b: parsed.rgb.b },
  };
}
