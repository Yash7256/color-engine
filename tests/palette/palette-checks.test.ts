import { describe, expect, it } from 'vitest';
import { runPaletteChecks } from '../../src/palette/palette-checks';
import type { PaletteChecksInput } from '../../src/palette/palette-checks';

const base: PaletteChecksInput = {
  mirrored: false,
  intendedHue: 205,
  intendedChroma: 0.1,
  primaryOklch: { l: 0.4, c: 0.1, h: 200 },
  secondaryOklch: { l: 0.5, c: 0.1, h: 205 },
};

describe('runPaletteChecks', () => {
  it('returns PRIMARY_ACHROMATIC only when mirrored', () => {
    const issues = runPaletteChecks({
      mirrored: true,
      intendedHue: 0,
      intendedChroma: 0.1,
      primaryOklch: { l: 0.5, c: 0, h: 0 },
      secondaryOklch: { l: 0.5, c: 0, h: 0 },
    });
    expect(issues).toEqual([
      {
        code: 'PRIMARY_ACHROMATIC',
        role: null,
        message: 'Primary has no usable hue, so the secondary mirrors it.',
      },
    ]);
  });

  it('returns an empty array when nothing triggers', () => {
    expect(runPaletteChecks(base)).toEqual([]);
  });

  it('triggers ROLES_TOO_CLOSE with exact message', () => {
    const issues = runPaletteChecks({
      ...base,
      primaryOklch: { l: 0, c: 0, h: 0 },
      secondaryOklch: { l: 0.01, c: 0, h: 0 },
      intendedHue: 0,
      intendedChroma: 0.1,
    });
    expect(issues).toContainEqual({
      code: 'ROLES_TOO_CLOSE',
      role: 'secondary',
      message: 'Secondary base is only 0.01 from the primary (minimum 0.04).',
      value: 0.01,
      limit: 0.04,
    });
  });

  it('triggers SECONDARY_HUE_DRIFT with exact message', () => {
    const issues = runPaletteChecks({
      ...base,
      intendedHue: 200,
      secondaryOklch: { l: 0.5, c: 0.1, h: 210 },
    });
    expect(issues).toContainEqual({
      code: 'SECONDARY_HUE_DRIFT',
      role: 'secondary',
      message:
        'Secondary hue differs from the intended hue by 10 degrees after rounding to HEX (limit 2.5).',
      value: 10,
      limit: 2.5,
    });
  });

  it('triggers SECONDARY_CLIPPED with exact message', () => {
    const issues = runPaletteChecks({
      ...base,
      intendedChroma: 0.2,
      secondaryOklch: { l: 0.5, c: 0.1, h: 205 },
    });
    expect(issues).toContainEqual({
      code: 'SECONDARY_CLIPPED',
      role: 'secondary',
      message: 'Secondary chroma was reduced to 0.5 of its target to fit the sRGB gamut.',
      value: 0.5,
      limit: 0.85,
    });
  });

  it('returns issues in the fixed order', () => {
    const issues = runPaletteChecks({
      mirrored: false,
      intendedHue: 200,
      intendedChroma: 0.1,
      primaryOklch: { l: 0.5, c: 0.1, h: 200 },
      secondaryOklch: { l: 0.51, c: 0.1, h: 210 },
    });
    expect(issues.map((issue) => issue.code)).toEqual(['ROLES_TOO_CLOSE', 'SECONDARY_HUE_DRIFT']);
  });

  it('does not trigger ROLES_TOO_CLOSE at exactly the limit distance', () => {
    const issues = runPaletteChecks({
      mirrored: false,
      intendedHue: 0,
      intendedChroma: 0.1,
      primaryOklch: { l: 0, c: 0, h: 0 },
      secondaryOklch: { l: 0.04, c: 0, h: 0 },
    });
    expect(issues.map((issue) => issue.code)).not.toContain('ROLES_TOO_CLOSE');
  });

  it('does not trigger SECONDARY_HUE_DRIFT at exactly the tolerance', () => {
    const issues = runPaletteChecks({
      ...base,
      intendedHue: 200,
      secondaryOklch: { l: 0.5, c: 0.125, h: 202 },
    });
    expect(issues.map((issue) => issue.code)).not.toContain('SECONDARY_HUE_DRIFT');
  });

  it('does not trigger SECONDARY_CLIPPED at exactly the limit ratio', () => {
    const issues = runPaletteChecks({
      ...base,
      intendedHue: 205,
      intendedChroma: 1,
      secondaryOklch: { l: 0.5, c: 0.85, h: 205 },
    });
    expect(issues.map((issue) => issue.code)).not.toContain('SECONDARY_CLIPPED');
  });

  it('does not divide by zero when intendedChroma is 0', () => {
    const issues = runPaletteChecks({ ...base, intendedChroma: 0 });
    expect(issues.map((issue) => issue.code)).not.toContain('SECONDARY_CLIPPED');
  });
});
