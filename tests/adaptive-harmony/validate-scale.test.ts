import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import {
  ANCHOR_LIGHTNESS,
  ENDPOINT_TOLERANCE,
  HEX_ROUNDTRIP_TOLERANCE,
  HUE_CHECK_MIN_CHROMA,
  HUE_DRIFT_MAX,
  INTENDED_HUE_TOLERANCE,
  MIN_LIGHTNESS_STEP,
  MIN_LIGHTNESS_STEP_ERROR,
  SHADES,
  STEP_RATIO_MAX,
} from '../../src/adaptive-harmony/constants';
import type { Shade } from '../../src/adaptive-harmony/constants';
import { generateShades } from '../../src/adaptive-harmony/shade-generation';
import type { ShadeColor, ShadeScale } from '../../src/adaptive-harmony/shade-generation';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';
import { validateScale } from '../../src/adaptive-harmony/validate-scale';
import type {
  ScaleIssue,
  ScaleIssueCode,
  ScaleValidationResult,
} from '../../src/adaptive-harmony/validate-scale';
import { hexToOklch, oklchToHex } from '../../src/core/color-conversion';
import { ACHROMATIC_EPSILON, normalizeHue, oklabDistance } from '../../src/core/color-math';
import { parseHex } from '../../src/core/color-parser';
import type { OKLCH, ParsedHex } from '../../src/core/color-types';
import { fitChromaToGamut } from '../../src/core/gamut-mapping';
import {
  ALL_CODES,
  CODE_MESSAGES,
  CODE_SEVERITY,
  CORRUPTIONS,
  runFaultMatrix,
} from '../../scripts/stage5-fault-harness';

interface Built {
  parsed: ParsedHex;
  analysis: ReturnType<typeof analyzePrimary>;
  scale: ShadeScale;
  slot: Shade;
}

function mustParse(hex: string): ParsedHex {
  const parsed = parseHex(hex);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) {
    throw new Error(`parse failed: ${hex}`);
  }
  return parsed.value;
}

function build(hex: string, slot?: Shade): Built {
  const parsed = mustParse(hex);
  const analysis = analyzePrimary(parsed);
  const actualSlot = slot ?? getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed, analysis, actualSlot);
  return { parsed, analysis, scale, slot: actualSlot };
}

function cloneScale(scale: ShadeScale): ShadeScale {
  const copy = {} as ShadeScale;
  for (const shade of SHADES) {
    copy[shade] = {
      hex: scale[shade].hex,
      oklch: { ...scale[shade].oklch },
    };
  }
  return copy;
}

function withShade(scale: ShadeScale, shade: Shade, entry: ShadeColor): ShadeScale {
  const next = cloneScale(scale);
  next[shade] = entry;
  return next;
}

function fromHex(hex: string): OKLCH {
  const result = hexToOklch(hex);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`invalid hex: ${hex}`);
  }
  return result.value;
}

/** Align all non-slot intended hues to one primary hue, leaving HEX untouched. */
function withUniformHue(scale: ShadeScale, slot: Shade, hue: number): ShadeScale {
  const next = cloneScale(scale);
  for (const shade of SHADES) {
    if (shade !== slot) next[shade] = { ...next[shade], oklch: { ...next[shade].oklch, h: hue } };
  }
  return next;
}

/** Rotate both intended and final-HEX non-slot shades to one hue (for wrap-around tests). */
function withHueRotated(scale: ShadeScale, slot: Shade, hue: number): ShadeScale {
  const next = cloneScale(scale);
  for (const shade of SHADES) {
    if (shade === slot) continue;
    const hexOklch = fromHex(scale[shade].hex);
    const fitted = fitChromaToGamut({ l: hexOklch.l, c: hexOklch.c, h: hue });
    next[shade] = { hex: oklchToHex(fitted), oklch: { ...scale[shade].oklch, h: hue } };
  }
  return next;
}

function codes(result: ScaleValidationResult): ScaleIssueCode[] {
  return [...result.errors, ...result.warnings].map((issue) => issue.code);
}

function hasCode(result: ScaleValidationResult, code: ScaleIssueCode): boolean {
  return codes(result).includes(code);
}

function issueOf(result: ScaleValidationResult, code: ScaleIssueCode): ScaleIssue | undefined {
  return [...result.errors, ...result.warnings].find((issue) => issue.code === code);
}

function expectStructureFailure(result: ScaleValidationResult, message?: string): void {
  expect(result.ok).toBe(false);
  expect(result.errors).toHaveLength(1);
  expect(result.errors[0]?.code).toBe('STRUCTURE_INVALID');
  expect(result.errors[0]?.severity).toBe('error');
  expect(result.errors[0]?.message.length).toBeLessThanOrEqual(120);
  expect(result.warnings).toHaveLength(0);
  if (message !== undefined) {
    expect(result.errors[0]?.message).toBe(message);
  }
}

const SHADE_STRUCTURE_MESSAGE = 'Shade 200 must have a valid #RRGGBB hex and finite oklch {l,c,h}.';

/** Nearest gray HEX pair below and above a target final-HEX lightness step. */
function grayStepBracket(target: number): {
  below: { light: string; dark: string; step: number };
  above: { light: string; dark: string; step: number };
} {
  const grays = Array.from({ length: 256 }, (_, v) => ({
    hex: `#${v.toString(16).padStart(2, '0').repeat(3).toUpperCase()}`,
    l: fromHex(`#${v.toString(16).padStart(2, '0').repeat(3).toUpperCase()}`).l,
  }));
  let below = { light: '', dark: '', step: 0, error: Number.POSITIVE_INFINITY };
  let above = { light: '', dark: '', step: 0, error: Number.POSITIVE_INFINITY };
  for (let i = 0; i < grays.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      const step = grays[i]!.l - grays[j]!.l;
      const candidate = { light: grays[i]!.hex, dark: grays[j]!.hex, step };
      if (step < target && target - step < below.error) {
        below = { ...candidate, error: target - step };
      }
      if (step > target && step - target < above.error) {
        above = { ...candidate, error: step - target };
      }
    }
  }
  expect(below.step).toBeLessThan(target);
  expect(above.step).toBeGreaterThan(target);
  return { below, above };
}

/** Nearest gray HEX below and above ANCHOR_LIGHTNESS[shade] ± ENDPOINT_TOLERANCE. */
function grayEndpointBracket(shade: 50 | 950): {
  below: { hex: string; deviation: number };
  above: { hex: string; deviation: number };
} {
  const anchor = ANCHOR_LIGHTNESS[shade];
  let below = { hex: '', deviation: 0, error: Number.POSITIVE_INFINITY };
  let above = { hex: '', deviation: 0, error: Number.POSITIVE_INFINITY };
  for (let v = 0; v < 256; v += 1) {
    const hex = `#${v.toString(16).padStart(2, '0').repeat(3).toUpperCase()}`;
    const deviation = Math.abs(fromHex(hex).l - anchor);
    if (deviation < ENDPOINT_TOLERANCE && ENDPOINT_TOLERANCE - deviation < below.error) {
      below = { hex, deviation, error: ENDPOINT_TOLERANCE - deviation };
    }
    if (deviation > ENDPOINT_TOLERANCE && deviation - ENDPOINT_TOLERANCE < above.error) {
      above = { hex, deviation, error: deviation - ENDPOINT_TOLERANCE };
    }
  }
  expect(below.deviation).toBeLessThan(ENDPOINT_TOLERANCE);
  expect(above.deviation).toBeGreaterThan(ENDPOINT_TOLERANCE);
  return { below, above };
}

function hueDrift(a: number, b: number): number {
  const delta = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(delta, 360 - delta);
}

/** One deterministic case for every issue code, used by the table-driven message assertions. */
function messageCases(): Record<ScaleIssueCode, { result: ScaleValidationResult; shade?: Shade }> {
  const purple = build('#6750A4'); // slot 700
  const gray = build('#808080');

  const anchorBroken = cloneScale(purple.scale);
  anchorBroken[700] = { ...anchorBroken[700], hex: '#000000' };

  const intendedOrderBroken = withShade(purple.scale, 300, {
    hex: purple.scale[300].hex,
    oklch: { ...purple.scale[200].oklch },
  });

  const hexOrderBroken = cloneScale(purple.scale);
  const firstHex = hexOrderBroken[100].hex;
  hexOrderBroken[100] = { hex: purple.scale[200].hex, oklch: { ...purple.scale[200].oklch } };
  hexOrderBroken[200] = { hex: firstHex, oklch: { ...purple.scale[100].oklch } };

  const duplicateBroken = withShade(purple.scale, 100, {
    ...purple.scale[100],
    hex: purple.scale[50].hex.toLowerCase(),
  });

  const outOfGamutBroken = withShade(purple.scale, 500, {
    ...purple.scale[500],
    oklch: { l: 0.7, c: 0.4, h: 150 },
  });

  const roundtripBroken = withShade(purple.scale, 500, {
    ...purple.scale[500],
    oklch: { l: 0.2, c: 0.02, h: 250 },
  });

  const neutralFitted = fitChromaToGamut({
    l: gray.scale[500].oklch.l,
    c: 0.05,
    h: gray.analysis.oklch.h,
  });
  const neutralBroken = withShade(gray.scale, 500, {
    hex: oklchToHex(neutralFitted),
    oklch: neutralFitted,
  });

  const stepFitted = fitChromaToGamut({
    ...purple.scale[300].oklch,
    l: purple.scale[200].oklch.l - 0.015,
  });
  const minStepBroken = withShade(purple.scale, 300, {
    hex: oklchToHex(stepFitted),
    oklch: stepFitted,
  });

  const floorFitted = fitChromaToGamut({
    ...purple.scale[300].oklch,
    l: purple.scale[200].oklch.l - 0.001,
  });
  const floorBroken = withShade(purple.scale, 300, {
    hex: oklchToHex(floorFitted),
    oklch: floorFitted,
  });

  const ratioFitted = fitChromaToGamut({
    ...purple.scale[300].oklch,
    l: purple.scale[200].oklch.l - 0.02,
  });
  const ratioBroken = withShade(purple.scale, 300, {
    hex: oklchToHex(ratioFitted),
    oklch: ratioFitted,
  });

  const hueMismatchBroken = withShade(purple.scale, 500, {
    ...purple.scale[500],
    oklch: { ...purple.scale[500].oklch, h: purple.analysis.oklch.h + 0.01 },
  });

  const rotated = fitChromaToGamut({
    ...purple.scale[500].oklch,
    h: purple.scale[500].oklch.h + 10,
  });
  const hueDriftBroken = withShade(purple.scale, 500, { hex: oklchToHex(rotated), oklch: rotated });

  const endpointBroken = withShade(purple.scale, 50, {
    hex: '#F1F1F1',
    oklch: fromHex('#F1F1F1'),
  });

  return {
    STRUCTURE_INVALID: { result: validateScale(null, purple.parsed, purple.analysis, purple.slot) },
    ANCHOR_NOT_EXACT: {
      result: validateScale(anchorBroken, purple.parsed, purple.analysis, purple.slot),
    },
    INTENDED_LIGHTNESS_ORDER: {
      result: validateScale(intendedOrderBroken, purple.parsed, purple.analysis, purple.slot),
    },
    HEX_LIGHTNESS_ORDER: {
      result: validateScale(hexOrderBroken, purple.parsed, purple.analysis, purple.slot),
    },
    DUPLICATE_HEX: {
      result: validateScale(duplicateBroken, purple.parsed, purple.analysis, purple.slot),
    },
    OUT_OF_GAMUT: {
      result: validateScale(outOfGamutBroken, purple.parsed, purple.analysis, purple.slot),
    },
    HEX_ROUNDTRIP_DRIFT: {
      result: validateScale(roundtripBroken, purple.parsed, purple.analysis, purple.slot),
    },
    NEUTRAL_CHROMA: { result: validateScale(neutralBroken, gray.parsed, gray.analysis, gray.slot) },
    MIN_LIGHTNESS_STEP: {
      result: validateScale(minStepBroken, purple.parsed, purple.analysis, purple.slot),
    },
    MIN_LIGHTNESS_STEP_FLOOR: {
      result: validateScale(floorBroken, purple.parsed, purple.analysis, purple.slot),
    },
    STEP_RATIO: { result: validateScale(ratioBroken, purple.parsed, purple.analysis, purple.slot) },
    HUE_MISMATCH: {
      result: validateScale(hueMismatchBroken, purple.parsed, purple.analysis, purple.slot),
    },
    HUE_DRIFT: {
      result: validateScale(hueDriftBroken, purple.parsed, purple.analysis, purple.slot),
    },
    ENDPOINT_DEVIATION: {
      result: validateScale(endpointBroken, purple.parsed, purple.analysis, purple.slot),
    },
  };
}

describe('validateScale structure and defensive guards', () => {
  it('stops immediately when the scale is not an object', () => {
    const { parsed, analysis, slot } = build('#6750A4');
    for (const scale of [null, undefined, 'scale', 42, true, () => 0]) {
      expectStructureFailure(
        validateScale(scale, parsed, analysis, slot),
        'Scale must be an object.',
      );
    }
    // Arrays are objects but fail the exact key-set guard.
    expectStructureFailure(
      validateScale([], parsed, analysis, slot),
      'Scale must contain exactly the 11 shade keys (50..950).',
    );
  });

  it('reports structure failure for wrong key sets', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const keyMessage = 'Scale must contain exactly the 11 shade keys (50..950).';

    const missing = cloneScale(scale) as unknown as Record<string, unknown>;
    delete missing['500'];
    expectStructureFailure(validateScale(missing, parsed, analysis, slot), keyMessage);

    const wrongKey = cloneScale(scale) as unknown as Record<string, unknown>;
    delete wrongKey['500'];
    wrongKey['999'] = wrongKey['950'];
    expectStructureFailure(validateScale(wrongKey, parsed, analysis, slot), keyMessage);

    const extra = cloneScale(scale) as unknown as Record<string, unknown>;
    extra['999'] = extra['950'];
    expectStructureFailure(validateScale(extra, parsed, analysis, slot), keyMessage);

    expectStructureFailure(validateScale([], parsed, analysis, slot), keyMessage);
  });

  it('reports structure failure for malformed shade entries', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const base = cloneScale(scale);
    const funcOklch = Object.assign(() => 0, { ...base[200].oklch });
    const funcShade = Object.assign(() => 0, { hex: base[200].hex, oklch: { ...base[200].oklch } });

    const mutations: Record<string, (broken: Record<string, unknown>) => void> = {
      'not an object': (broken) => {
        broken['200'] = null;
      },
      'function carrying valid fields': (broken) => {
        broken['200'] = funcShade;
      },
      'hex not a string': (broken) => {
        broken['200'] = { ...base[200], hex: 123 };
      },
      'hex as object with toString': (broken) => {
        broken['200'] = { ...base[200], hex: { toString: () => '#AABBCC' } };
      },
      'hex too short': (broken) => {
        broken['200'] = { ...base[200], hex: '#FFF' };
      },
      'hex too long': (broken) => {
        broken['200'] = { ...base[200], hex: '#1234567' };
      },
      'hex with non-hex char': (broken) => {
        broken['200'] = { ...base[200], hex: '#ZZZZZZ' };
      },
      'hex with leading text': (broken) => {
        broken['200'] = { ...base[200], hex: 'x#123456' };
      },
      'oklch not an object': (broken) => {
        broken['200'] = { ...base[200], oklch: null };
      },
      'oklch is a function': (broken) => {
        broken['200'] = { ...base[200], oklch: funcOklch };
      },
      'l not a number': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, l: 'x' } };
      },
      'c not a number': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, c: 'x' } };
      },
      'h not a number': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, h: 'x' } };
      },
      'l is numeric string': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, l: '0.5' } };
      },
      'c is numeric string': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, c: '0.1' } };
      },
      'h is numeric string': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, h: '120' } };
      },
      'l out of range high': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, l: 1.1 } };
      },
      'l out of range low': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, l: -0.1 } };
      },
      'c negative': (broken) => {
        broken['200'] = { ...base[200], oklch: { ...base[200].oklch, c: -0.01 } };
      },
    };
    for (const [label, mutate] of Object.entries(mutations)) {
      const broken = cloneScale(scale) as unknown as Record<string, unknown>;
      mutate(broken);
      expectStructureFailure(
        validateScale(broken, parsed, analysis, slot),
        SHADE_STRUCTURE_MESSAGE,
      );
      expect(label).toBeTruthy();
    }
  });

  it('accepts l exactly at 0 and 1 in the structural guard', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    for (const l of [0, 1]) {
      const broken = withShade(scale, 500, {
        ...scale[500],
        oklch: { ...scale[500].oklch, l },
      });
      expect(hasCode(validateScale(broken, parsed, analysis, slot), 'STRUCTURE_INVALID')).toBe(
        false,
      );
    }
  });

  it('rejects NaN and Infinity in every oklch field', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const message = 'Shade 500 must have a valid #RRGGBB hex and finite oklch {l,c,h}.';
    for (const field of ['l', 'c', 'h'] as const) {
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const broken = cloneScale(scale) as unknown as Record<
          string,
          { oklch: Record<string, number> }
        >;
        broken['500'] = { ...scale[500], oklch: { ...scale[500].oklch, [field]: bad } };
        expectStructureFailure(validateScale(broken, parsed, analysis, slot), message);
      }
    }
  });

  it('guards parsed, analysis and slot shape/type', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const parsedMessage = 'Parsed primary must have a normalized #RRGGBB hex and rgb channels.';
    const analysisMessage = 'Primary analysis must have isAchromatic and a finite oklch.';
    const slotMessage = 'Slot must be one of the 11 shades (50..950).';
    for (const badParsed of [
      null,
      undefined,
      42,
      'x',
      {},
      { ...parsed, normalized: '#FFF' },
      { ...parsed, normalized: '00#6750A4' },
      { ...parsed, normalized: '#6750A400' },
      { ...parsed, normalized: 123 },
      { ...parsed, normalized: { toString: () => parsed.normalized } },
      { ...parsed, rgb: null },
      { ...parsed, rgb: { ...parsed.rgb, r: '103' } },
      { ...parsed, rgb: { ...parsed.rgb, r: 1.5 } },
      { ...parsed, rgb: { ...parsed.rgb, g: 256 } },
      { ...parsed, rgb: { ...parsed.rgb, b: -1 } },
      { ...parsed, rgb: { ...parsed.rgb, b: Number.NaN } },
    ]) {
      expectStructureFailure(
        validateScale(scale, badParsed as ParsedHex, analysis, slot),
        parsedMessage,
      );
    }
    for (const badAnalysis of [
      null,
      undefined,
      42,
      'x',
      {},
      { ...analysis, isAchromatic: 'no' },
      { ...analysis, oklch: null },
      { ...analysis, oklch: { ...analysis.oklch, c: Number.NaN } },
      { ...analysis, oklch: { ...analysis.oklch, l: Number.NaN } },
      { ...analysis, oklch: { ...analysis.oklch, h: Number.POSITIVE_INFINITY } },
    ]) {
      expectStructureFailure(
        validateScale(scale, parsed, badAnalysis as typeof analysis, slot),
        analysisMessage,
      );
    }
    for (const badSlot of [null, undefined, 0, 42, 999, -50, '600', Number.NaN, {}]) {
      expectStructureFailure(validateScale(scale, parsed, analysis, badSlot as Shade), slotMessage);
    }
  });

  it('never throws on throwing getters, proxies or null-prototype objects and echoes <= 32 chars', () => {
    const { parsed, analysis, slot } = build('#6750A4');
    const throwing = Object.create(null) as Record<string, unknown>;
    for (const shade of SHADES) {
      Object.defineProperty(throwing, String(shade), {
        enumerable: true,
        get: () => {
          if (shade === 50) throw new Error('injected throwing getter');
          return { hex: '#6750A4', oklch: { l: 0.5, c: 0.1, h: 300 } };
        },
      });
    }
    expectStructureFailure(
      validateScale(throwing, parsed, analysis, slot),
      'Malformed input (<unprintable>): scale validation aborted.',
    );

    const proxy = new Proxy(
      {
        toString: () => {
          throw new Error('bad toString');
        },
      },
      {
        ownKeys: () => {
          throw new Error('bad ownKeys');
        },
      },
    );
    expectStructureFailure(
      validateScale(proxy, parsed, analysis, slot),
      'Malformed input (<unprintable>): scale validation aborted.',
    );

    const unprintable = cloneScale(build('#6750A4').scale) as unknown as Record<string, unknown>;
    Object.defineProperty(unprintable, Symbol.toPrimitive, {
      value: () => {
        throw new Error('bad string conversion');
      },
    });
    Object.defineProperty(unprintable['500'] as object, 'hex', {
      get: () => {
        throw new Error('bad hex getter');
      },
    });
    expectStructureFailure(
      validateScale(unprintable, parsed, analysis, slot),
      'Malformed input (<unprintable>): scale validation aborted.',
    );

    // Force the outer catch with an object whose string conversion is long and dirty.
    const dirtyPreview = '\u0000\u0001   ' + 'Z'.repeat(120);
    const longScale = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('bad ownKeys');
        },
        get: (_target, prop) => (prop === Symbol.toPrimitive ? () => dirtyPreview : undefined),
      },
    );
    const longResult = validateScale(longScale, parsed, analysis, slot);
    expectStructureFailure(
      longResult,
      `Malformed input (${'Z'.repeat(32)}): scale validation aborted.`,
    );
    expect(longResult.errors[0]?.message).not.toContain('Z'.repeat(33));

    const controlScale = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('bad ownKeys');
        },
        get: (_target, prop) => (prop === Symbol.toPrimitive ? () => 'A\u0001B' : undefined),
      },
    );
    expectStructureFailure(
      validateScale(controlScale, parsed, analysis, slot),
      'Malformed input (A B): scale validation aborted.',
    );

    const badParsed = Object.defineProperty({}, 'normalized', {
      get: () => {
        throw new Error('bad parsed');
      },
    });
    expectStructureFailure(
      validateScale(build('#6750A4').scale, badParsed as ParsedHex, analysis, slot),
    );
    const badAnalysis = Object.defineProperty({}, 'isAchromatic', {
      get: () => {
        throw new Error('bad analysis');
      },
    });
    expectStructureFailure(
      validateScale(build('#6750A4').scale, parsed, badAnalysis as typeof analysis, slot),
    );
  });

  it('does not modify the scale', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const before = JSON.stringify(scale);
    validateScale(scale, parsed, analysis, slot);
    expect(JSON.stringify(scale)).toBe(before);
  });
});

describe('validateScale messages, severities and fields', () => {
  it('has one exact message and severity for every issue code', () => {
    const cases = messageCases();
    expect(Object.keys(cases).sort()).toEqual([...ALL_CODES].sort());
    for (const code of ALL_CODES) {
      const { result } = cases[code];
      const found = issueOf(result, code);
      expect(found, code).toBeDefined();
      expect(found?.code, code).toBe(code);
      expect(found?.severity, code).toBe(CODE_SEVERITY[code]);
      expect(found?.message, code).toBe(CODE_MESSAGES[code]);
      expect(result.ok).toBe(
        CODE_SEVERITY[code] === 'warning' ? result.errors.length === 0 : false,
      );
      if (CODE_SEVERITY[code] === 'error') {
        expect(
          result.errors.some((issue) => issue.code === code),
          code,
        ).toBe(true);
      } else {
        expect(
          result.warnings.some((issue) => issue.code === code),
          code,
        ).toBe(true);
      }
      if (code !== 'STRUCTURE_INVALID') {
        expect(issueOf(result, 'STRUCTURE_INVALID'), code).toBeUndefined();
      }
    }
  });

  it('reports shade and value only when they are defined', () => {
    const cases = messageCases();
    expect(cases['STRUCTURE_INVALID'].result.errors[0]).not.toHaveProperty('shade');
    expect(cases['STRUCTURE_INVALID'].result.errors[0]).not.toHaveProperty('value');
    expect(cases['STEP_RATIO'].result.warnings[0]).not.toHaveProperty('shade');
    expect(cases['STEP_RATIO'].result.warnings[0]?.value).toBeGreaterThan(STEP_RATIO_MAX);
    expect(issueOf(cases['HEX_ROUNDTRIP_DRIFT'].result, 'HEX_ROUNDTRIP_DRIFT')?.shade).toBe(500);
    expect(
      issueOf(cases['HEX_ROUNDTRIP_DRIFT'].result, 'HEX_ROUNDTRIP_DRIFT')?.value,
    ).toBeGreaterThan(HEX_ROUNDTRIP_TOLERANCE);
    expect(issueOf(cases['ENDPOINT_DEVIATION'].result, 'ENDPOINT_DEVIATION')?.shade).toBe(50);
    expect(
      issueOf(cases['ENDPOINT_DEVIATION'].result, 'ENDPOINT_DEVIATION')?.value,
    ).toBeGreaterThan(ENDPOINT_TOLERANCE);
  });

  it('tolerates a scale whose every step is zero (no positive normalized steps)', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const identical = cloneScale(scale);
    for (const shade of SHADES) {
      identical[shade] = { ...identical[shade], hex: parsed.normalized };
    }
    const result = validateScale(identical, parsed, analysis, slot);
    expect(result.ok).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toContain('DUPLICATE_HEX');
    expect(result.errors.map((issue) => issue.code)).not.toContain('STRUCTURE_INVALID');
    expect(result.warnings.map((issue) => issue.code)).not.toContain('STEP_RATIO');
  });
});

describe('validateScale exact thresholds', () => {
  it('Check 6: allows linear channels up to 1 + GAMUT_EPSILON inclusive and rejects above', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    // c = 0.19151256311488474 at l = 0.7, h = 30 yields max channel === 1 + GAMUT_EPSILON.
    const exact = { l: 0.7, c: 0.19151256311488474, h: 30 };
    const above = { ...exact, c: 0.19151256311488501 };
    expect(
      hasCode(
        validateScale(
          withShade(scale, 500, { ...scale[500], oklch: exact }),
          parsed,
          analysis,
          slot,
        ),
        'OUT_OF_GAMUT',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(
          withShade(scale, 500, { ...scale[500], oklch: above }),
          parsed,
          analysis,
          slot,
        ),
        'OUT_OF_GAMUT',
      ),
    ).toBe(true);
  });

  it('Checks 3-5: equal adjacent final-HEX lightness, duplicate HEX and case-insensitive duplicates', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const sameHex = withShade(scale, 300, { hex: scale[200].hex, oklch: { ...scale[200].oklch } });
    const result = validateScale(sameHex, parsed, analysis, slot);
    expect(hasCode(result, 'HEX_LIGHTNESS_ORDER')).toBe(true);
    expect(hasCode(result, 'DUPLICATE_HEX')).toBe(true);

    const lowerDuplicate = withShade(scale, 100, {
      ...scale[100],
      hex: scale[50].hex.toLowerCase(),
    });
    expect(hasCode(validateScale(lowerDuplicate, parsed, analysis, slot), 'DUPLICATE_HEX')).toBe(
      true,
    );
  });

  it('Check 7: just below / on / just above HEX_ROUNDTRIP_TOLERANCE', () => {
    const { parsed, analysis, scale, slot } = build('#000000'); // slot 950, fromHex(950).l === 0
    const at = (delta: number) =>
      withShade(scale, 950, {
        hex: '#000000',
        oklch: { l: HEX_ROUNDTRIP_TOLERANCE + delta, c: 0, h: 0 },
      });
    const below = validateScale(at(-1e-6), parsed, analysis, slot);
    const exact = validateScale(at(0), parsed, analysis, slot);
    const above = validateScale(at(1e-6), parsed, analysis, slot);
    expect(hasCode(below, 'HEX_ROUNDTRIP_DRIFT')).toBe(false);
    expect(exact.warnings.find((i) => i.code === 'HEX_ROUNDTRIP_DRIFT')?.value).toBeUndefined();
    expect(hasCode(exact, 'HEX_ROUNDTRIP_DRIFT')).toBe(false);
    expect(issueOf(exact, 'OUT_OF_GAMUT')).toBeUndefined();
    expect(issueOf(above, 'HEX_ROUNDTRIP_DRIFT')?.value).toBeGreaterThan(HEX_ROUNDTRIP_TOLERANCE);
  });

  it('Check 8: ACHROMATIC_EPSILON separates neutral and tinted grays inclusively', () => {
    const { parsed, analysis, scale, slot } = build('#808080');
    const at = (c: number) =>
      withShade(scale, 500, {
        ...scale[500],
        oklch: { ...scale[500].oklch, c },
      });
    expect(
      hasCode(
        validateScale(at(ACHROMATIC_EPSILON - 1e-9), parsed, analysis, slot),
        'NEUTRAL_CHROMA',
      ),
    ).toBe(false);
    expect(
      hasCode(validateScale(at(ACHROMATIC_EPSILON), parsed, analysis, slot), 'NEUTRAL_CHROMA'),
    ).toBe(true);
    expect(
      hasCode(
        validateScale(at(ACHROMATIC_EPSILON + 1e-9), parsed, analysis, slot),
        'NEUTRAL_CHROMA',
      ),
    ).toBe(true);
  });

  it('Check 9: warning below MIN_LIGHTNESS_STEP and floor error below MIN_LIGHTNESS_STEP_ERROR', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const warnBracket = grayStepBracket(MIN_LIGHTNESS_STEP);
    const floorBracket = grayStepBracket(MIN_LIGHTNESS_STEP_ERROR);
    const place = (light: string, dark: string): ShadeScale => {
      let next = withShade(scale, 400, { hex: light, oklch: fromHex(light) });
      next = withShade(next, 500, { hex: dark, oklch: fromHex(dark) });
      return next;
    };
    const warnBelow = validateScale(
      place(warnBracket.below.light, warnBracket.below.dark),
      parsed,
      analysis,
      slot,
    );
    const warnAbove = validateScale(
      place(warnBracket.above.light, warnBracket.above.dark),
      parsed,
      analysis,
      slot,
    );
    expect(warnBracket.below.step).toBeLessThan(MIN_LIGHTNESS_STEP);
    expect(warnBracket.above.step).toBeGreaterThan(MIN_LIGHTNESS_STEP);
    expect(hasCode(warnBelow, 'MIN_LIGHTNESS_STEP')).toBe(true);
    expect(hasCode(warnAbove, 'MIN_LIGHTNESS_STEP')).toBe(false);

    const floorBelow = validateScale(
      place(floorBracket.below.light, floorBracket.below.dark),
      parsed,
      analysis,
      slot,
    );
    const floorAbove = validateScale(
      place(floorBracket.above.light, floorBracket.above.dark),
      parsed,
      analysis,
      slot,
    );
    expect(floorBracket.below.step).toBeLessThan(MIN_LIGHTNESS_STEP_ERROR);
    expect(floorBracket.above.step).toBeGreaterThan(MIN_LIGHTNESS_STEP_ERROR);
    expect(hasCode(floorBelow, 'MIN_LIGHTNESS_STEP_FLOOR')).toBe(true);
    expect(hasCode(floorAbove, 'MIN_LIGHTNESS_STEP_FLOOR')).toBe(false);
    expect(hasCode(floorAbove, 'MIN_LIGHTNESS_STEP')).toBe(true);
  });

  it('Check 10: normalized final-HEX step ratio warning above STEP_RATIO_MAX', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    // Shade 300 HEX values produce normalized max/min ratios 3.995872 and 4.024359.
    const below = withShade(scale, 300, { hex: '#A194D3', oklch: fromHex('#A194D3') });
    const above = withShade(scale, 300, { hex: '#9688C6', oklch: fromHex('#9688C6') });
    const ratioBelow = validateScale(below, parsed, analysis, slot);
    const ratioAbove = validateScale(above, parsed, analysis, slot);
    expect(hasCode(ratioBelow, 'STEP_RATIO')).toBe(false);
    expect(issueOf(ratioAbove, 'STEP_RATIO')?.value).toBeGreaterThan(STEP_RATIO_MAX);
    expect(issueOf(ratioAbove, 'STEP_RATIO')?.shade).toBeUndefined();

    // Guard division by zero when all final-HEX distances are zero.
    const flat = cloneScale(scale);
    const same = { hex: scale[50].hex, oklch: fromHex(scale[50].hex) };
    for (const shade of SHADES) flat[shade] = { ...same };
    expect(hasCode(validateScale(flat, parsed, analysis, slot), 'STEP_RATIO')).toBe(false);

    // A single zero normalized step must be ignored rather than dividing by zero.
    const oneZero = withShade(scale, 300, { hex: scale[200].hex, oklch: { ...scale[200].oklch } });
    expect(hasCode(validateScale(oneZero, parsed, analysis, slot), 'STEP_RATIO')).toBe(false);
  });

  it('Check 11a: intended hue tolerance and chroma gate with circular wrap', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    const zeroHue = { ...analysis, oklch: { ...analysis.oklch, h: 0 } };
    const aligned = withUniformHue(scale, slot, 0);
    const at = (c: number, h: number) =>
      withShade(aligned, 500, {
        ...aligned[500],
        oklch: { ...aligned[500].oklch, c, h },
      });
    expect(
      hasCode(
        validateScale(at(0.1, INTENDED_HUE_TOLERANCE - 1e-9), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at(0.1, INTENDED_HUE_TOLERANCE), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at(0.1, INTENDED_HUE_TOLERANCE + 1e-9), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(true);
    // Wrap-around: 359.9999995 vs 0.0000005 is 0.000001 degrees apart.
    expect(
      hasCode(
        validateScale(at(0.1, -INTENDED_HUE_TOLERANCE / 2), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at(0.1, 360 - INTENDED_HUE_TOLERANCE / 2), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at(0.1, 360 - INTENDED_HUE_TOLERANCE * 2), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(true);

    // Chroma gate at ACHROMATIC_EPSILON: hue mismatch only for chromatic intended shades.
    expect(
      hasCode(
        validateScale(at(ACHROMATIC_EPSILON - 1e-9, 5), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(false);
    expect(
      hasCode(validateScale(at(ACHROMATIC_EPSILON, 5), parsed, zeroHue, slot), 'HUE_MISMATCH'),
    ).toBe(true);
    expect(
      hasCode(
        validateScale(at(ACHROMATIC_EPSILON + 1e-9, 5), parsed, zeroHue, slot),
        'HUE_MISMATCH',
      ),
    ).toBe(true);
  });

  it('Check 11b: HUE_DRIFT_MAX, HUE_CHECK_MIN_CHROMA gate and wrap-around', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    // Shade 500 HEX values with final-HEX hue drift 4.996074° and 5.007747°.
    const at = (hex: string, c = scale[500].oklch.c) =>
      withShade(scale, 500, {
        hex,
        oklch: { ...scale[500].oklch, c },
      });
    expect(hueDrift(fromHex('#817798').h, analysis.oklch.h)).toBeLessThan(HUE_DRIFT_MAX);
    expect(hueDrift(fromHex('#874FD7').h, analysis.oklch.h)).toBeGreaterThan(HUE_DRIFT_MAX);
    expect(hasCode(validateScale(at('#817798'), parsed, analysis, slot), 'HUE_DRIFT')).toBe(false);
    expect(hasCode(validateScale(at('#874FD7'), parsed, analysis, slot), 'HUE_DRIFT')).toBe(true);
    // Exact chroma gate at HUE_CHECK_MIN_CHROMA.
    expect(
      hasCode(
        validateScale(at('#874FD7', HUE_CHECK_MIN_CHROMA - 1e-9), parsed, analysis, slot),
        'HUE_DRIFT',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at('#874FD7', HUE_CHECK_MIN_CHROMA), parsed, analysis, slot),
        'HUE_DRIFT',
      ),
    ).toBe(true);
    expect(
      hasCode(
        validateScale(at('#874FD7', HUE_CHECK_MIN_CHROMA + 1e-9), parsed, analysis, slot),
        'HUE_DRIFT',
      ),
    ).toBe(true);

    // Wrap-around at 360: primary hue 359, final HEX hue 1 -> drift 2° (ok), hue 352 -> drift 7° (warn).
    const wrapped = { ...analysis, oklch: { ...analysis.oklch, h: 359 } };
    const rotated = withHueRotated(scale, slot, 359);
    const near = fitChromaToGamut({ l: 0.6, c: 0.1, h: 1 });
    const far = fitChromaToGamut({ l: 0.6, c: 0.1, h: 352 });
    expect(
      hasCode(
        validateScale(
          withShade(rotated, 500, {
            hex: oklchToHex(near),
            oklch: { ...rotated[500].oklch, h: 359 },
          }),
          parsed,
          wrapped,
          slot,
        ),
        'HUE_DRIFT',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(
          withShade(rotated, 500, {
            hex: oklchToHex(far),
            oklch: { ...rotated[500].oklch, h: 359 },
          }),
          parsed,
          wrapped,
          slot,
        ),
        'HUE_DRIFT',
      ),
    ).toBe(true);
  });

  it('Check 12: ENDPOINT_TOLERANCE on both endpoints and skips the slot endpoint', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4'); // slot 700
    const shade50 = grayEndpointBracket(50);
    const shade950 = grayEndpointBracket(950);
    const at50 = (hex: string) => withShade(scale, 50, { hex, oklch: fromHex(hex) });
    const at950 = (hex: string) => withShade(scale, 950, { hex, oklch: fromHex(hex) });
    expect(
      hasCode(validateScale(at50(shade50.below.hex), parsed, analysis, slot), 'ENDPOINT_DEVIATION'),
    ).toBe(false);
    expect(
      hasCode(validateScale(at50(shade50.above.hex), parsed, analysis, slot), 'ENDPOINT_DEVIATION'),
    ).toBe(true);
    expect(
      hasCode(
        validateScale(at950(shade950.below.hex), parsed, analysis, slot),
        'ENDPOINT_DEVIATION',
      ),
    ).toBe(false);
    const dev950 = issueOf(
      validateScale(at950(shade950.above.hex), parsed, analysis, slot),
      'ENDPOINT_DEVIATION',
    );
    expect(dev950?.code).toBe('ENDPOINT_DEVIATION');
    expect(dev950?.severity).toBe('error');
    expect(dev950?.shade).toBe(950);
    expect(dev950?.message).toBe(
      'Final HEX lightness for shade 950 deviates too far from its anchor.',
    );

    // Slot 50 skips the shade-50 endpoint check; slot 950 skips the shade-950 endpoint check.
    const anchored50 = build('#F5F3FF', 50);
    expect(
      hasCode(
        validateScale(anchored50.scale, anchored50.parsed, anchored50.analysis, 50),
        'ENDPOINT_DEVIATION',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(
          withShade(anchored50.scale, 950, {
            hex: shade950.above.hex,
            oklch: fromHex(shade950.above.hex),
          }),
          anchored50.parsed,
          anchored50.analysis,
          50,
        ),
        'ENDPOINT_DEVIATION',
      ),
    ).toBe(true);
    const anchored950 = build('#14082D', 950);
    expect(
      hasCode(
        validateScale(anchored950.scale, anchored950.parsed, anchored950.analysis, 950),
        'ENDPOINT_DEVIATION',
      ),
    ).toBe(false);
    expect(
      hasCode(
        validateScale(at50(shade50.above.hex), anchored950.parsed, anchored950.analysis, 950),
        'ENDPOINT_DEVIATION',
      ),
    ).toBe(true);
  });
});

describe('validateScale fault-injection harness', () => {
  it('detects every injected fault with no false negatives and no spurious codes (200 seeded scales)', () => {
    const raw = JSON.parse(readFileSync('tests/acceptance/stage4-fixtures.json', 'utf8')) as {
      fixtures: Array<{ primary: string }>;
    };
    const { rows, records } = runFaultMatrix(
      0x5a9e5a9e,
      200,
      raw.fixtures.map((f) => f.primary),
    );
    expect(rows.map((row) => row.name).sort()).toEqual(CORRUPTIONS.map((spec) => spec.name).sort());
    expect(records.length).toBeGreaterThan(4000);
    for (const row of rows) {
      expect(row.applicable, row.name).toBeGreaterThan(0);
      expect(row.expectedHit, row.name).toBeGreaterThan(0);
      expect(row.missed, row.name).toBe(0);
      expect(row.spurious, row.name).toBe(0);
      if (row.expected.every((code) => CODE_SEVERITY[code] === 'error')) {
        expect(row.anyError, row.name).toBe(row.applicable);
      }
    }
  });
});

describe('validateScale regression sweeps', () => {
  it('returns zero errors for the existing test color set', () => {
    const hexes = [
      '#6750A4',
      '#D0BCFF',
      '#FF0000',
      '#00FF00',
      '#0000FF',
      '#808080',
      '#FFFFFF',
      '#000000',
      '#1A1A1A',
      '#F5F5F5',
    ];
    for (const hex of hexes) {
      const { parsed, analysis, scale, slot } = build(hex);
      const result = validateScale(scale, parsed, analysis, slot);
      expect(result.errors, hex).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  it('sweeps ~4096 colors (every 17th RGB channel), excluding check 7', () => {
    const values: number[] = [];
    for (let v = 0; v <= 255; v += 17) values.push(v);
    expect(values).toHaveLength(16);

    let count = 0;
    for (const r of values) {
      for (const g of values) {
        for (const b of values) {
          const hex =
            '#' +
            r.toString(16).padStart(2, '0').toUpperCase() +
            g.toString(16).padStart(2, '0').toUpperCase() +
            b.toString(16).padStart(2, '0').toUpperCase();
          const { parsed, analysis, scale, slot } = build(hex);
          const result = validateScale(scale, parsed, analysis, slot);
          // Check 7 tolerances are reported by scripts/scale-survey.ts during calibration.
          const blockingErrors = result.errors.filter(
            (issue) => issue.code !== 'HEX_ROUNDTRIP_DRIFT',
          );
          if (blockingErrors.length > 0) {
            throw new Error(`${hex} produced errors: ${JSON.stringify(blockingErrors)}`);
          }
          count += 1;
        }
      }
    }
    expect(count).toBe(4096);
  });

  it('does not use unintended OKLCH for Check 9 or Check 10', () => {
    const { parsed, analysis, scale, slot } = build('#6750A4');
    // Shift only intended oklch.l of shade 300 upward so intended L order breaks,
    // but leave final HEX values untouched: Check 9/10 must not fire.
    const broken = withShade(scale, 300, {
      ...scale[300],
      oklch: { ...scale[300].oklch, l: scale[200].oklch.l },
    });
    const result = validateScale(broken, parsed, analysis, slot);
    expect(hasCode(result, 'INTENDED_LIGHTNESS_ORDER')).toBe(true);
    expect(hasCode(result, 'MIN_LIGHTNESS_STEP')).toBe(false);
    expect(hasCode(result, 'MIN_LIGHTNESS_STEP_FLOOR')).toBe(false);
    expect(hasCode(result, 'STEP_RATIO')).toBe(false);
    expect(oklabDistance(scale[300].oklch, fromHex(scale[300].hex))).toBeLessThan(
      HEX_ROUNDTRIP_TOLERANCE,
    );
  });
});
