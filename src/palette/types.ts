import type { AdaptiveHarmonyResult } from '../adaptive-harmony/entry';

export type PaletteDirection = 'cw' | 'ccw';
export interface SecondaryOptions {
  angle?: number;
  direction?: PaletteDirection;
}
export interface PaletteOptions {
  primary: string;
  secondary?: SecondaryOptions;
}

export type PaletteIssueCode =
  'PRIMARY_ACHROMATIC' | 'ROLES_TOO_CLOSE' | 'SECONDARY_HUE_DRIFT' | 'SECONDARY_CLIPPED';
export interface PaletteIssue {
  code: PaletteIssueCode;
  role: 'secondary' | null;
  message: string;
  value?: number;
  limit?: number;
}
export interface SecondaryDerivation {
  harmony: 'analogous';
  angle: number;
  direction: PaletteDirection;
  sourceHue: number;
  intendedHue: number | null;
  relativeSaturation: number;
  mirrored: boolean;
}
export interface PaletteRole extends AdaptiveHarmonyResult {
  derivation: SecondaryDerivation;
}
export interface AdaptivePalette {
  mode: 'adaptive-palette';
  roles: { primary: AdaptiveHarmonyResult; secondary: PaletteRole };
  metadata: { paletteVersion: string; algorithmVersion: string; warnings: PaletteIssue[] };
}
