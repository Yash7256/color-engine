/**
 * Public entry point for adaptive-harmony: adaptive harmony generation,
 * strict hex parsing, and engine error types.
 */

export { ALGORITHM_VERSION, SHADES } from './adaptive-harmony/index';
export type { Shade } from './adaptive-harmony/index';
export { ColorEngineError } from './adaptive-harmony/index';
export type { ColorEngineErrorOptions, ColorEngineErrorCode } from './adaptive-harmony/index';
export { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony } from './adaptive-harmony/index';
export type {
  AdaptiveHarmonyOptions,
  AdaptiveHarmonyPrimary,
  AdaptiveHarmonyResult,
  AdaptiveHarmonyWarning,
} from './adaptive-harmony/index';
export type { ScaleIssue, ScaleIssueCode, ScaleIssueSeverity } from './adaptive-harmony/index';

export { COLOR_ERROR_MESSAGES, parseHex } from './core/index';
export type { ColorError, ColorErrorCode, ParseHexResult, ParsedHex, Result } from './core/index';

export { generateAdaptivePalette, tryGenerateAdaptivePalette } from './palette/index';
export type {
  AdaptivePalette,
  PaletteDirection,
  PaletteIssue,
  PaletteIssueCode,
  PaletteOptions,
  PaletteRole,
  SecondaryDerivation,
  SecondaryOptions,
} from './palette/types';
