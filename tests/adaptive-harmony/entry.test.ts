import { describe, expect, it, vi } from 'vitest';
import {
  ALGORITHM_VERSION,
  generateAdaptiveHarmony,
  tryGenerateAdaptiveHarmony,
} from '../../src/index';
import { ColorEngineError } from '../../src/adaptive-harmony/errors';
import type { Shade } from '../../src/index';
import type { ScaleIssue } from '../../src/adaptive-harmony/validate-scale';
import { parseHex } from '../../src/core/color-parser';

const stubs = vi.hoisted(() => ({
  validateScale: undefined as ((...args: unknown[]) => unknown) | undefined,
  analyzePrimary: undefined as ((...args: unknown[]) => unknown) | undefined,
}));

vi.mock('../../src/adaptive-harmony/validate-scale', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/adaptive-harmony/validate-scale')>();
  return {
    ...actual,
    validateScale: (...args: Parameters<typeof actual.validateScale>): unknown =>
      stubs.validateScale ? stubs.validateScale(...args) : actual.validateScale(...args),
  };
});

vi.mock('../../src/adaptive-harmony/analyze-primary', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/adaptive-harmony/analyze-primary')>();
  return {
    ...actual,
    analyzePrimary: (...args: Parameters<typeof actual.analyzePrimary>): unknown =>
      stubs.analyzePrimary ? stubs.analyzePrimary(...args) : actual.analyzePrimary(...args),
  };
});

function useStub(fn: ((...args: unknown[]) => unknown) | undefined): void {
  stubs.validateScale = fn;
}

function useAnalysisStub(fn: ((...args: unknown[]) => unknown) | undefined): void {
  stubs.analyzePrimary = fn;
}

describe('options contract', () => {
  const valid: Array<{ label: string; options: unknown }> = [
    { label: 'plain object', options: { primary: '#6750A4' } },
    { label: 'short hex', options: { primary: '#f60' } },
    { label: 'frozen object', options: Object.freeze({ primary: '#6750A4' }) },
    {
      label: 'null-prototype object',
      options: Object.assign(Object.create(null), { primary: '#6750A4' }),
    },
  ];

  for (const { label, options } of valid) {
    it(`accepts ${label}`, () => {
      const result = generateAdaptiveHarmony(options);
      expect(result.mode).toBe('adaptive-harmony');
      expect(result.metadata.algorithmVersion).toBe(ALGORITHM_VERSION);
    });
  }

  const throwingToString = {
    primary: 1,
    toString(): string {
      throw new Error('toString boom');
    },
  };
  const throwingGetter = {
    get primary(): string {
      throw new Error('getter boom');
    },
  };
  const throwingOwnKeys = new Proxy(
    { primary: '#6750A4' },
    {
      ownKeys(): string[] {
        throw new Error('ownKeys boom');
      },
    },
  );
  const inheritedPrimary = Object.create({ primary: '#6750A4' }) as object;
  const longInput = `#${'A'.repeat(200)}`;

  const plainReason = 'Options must be a plain object with only a "primary" key';
  const oneKeyReason = 'Options must have exactly one "primary" key';
  const valueReason = 'Options must include a "primary" value';
  const unsafeReason = 'Options could not be inspected safely';

  const invalid: Array<{ label: string; options: unknown; reason: string }> = [
    { label: 'null', options: null, reason: plainReason },
    { label: 'undefined', options: undefined, reason: plainReason },
    { label: 'array', options: ['#6750A4'], reason: plainReason },
    { label: 'string', options: '#6750A4', reason: plainReason },
    { label: 'number', options: 42, reason: plainReason },
    { label: 'boolean', options: true, reason: plainReason },
    { label: 'function', options: () => '#6750A4', reason: plainReason },
    { label: 'date', options: new Date(0), reason: plainReason },
    { label: 'empty object', options: {}, reason: oneKeyReason },
    {
      label: 'missing primary with extra key',
      options: { other: '#6750A4' },
      reason: oneKeyReason,
    },
    { label: 'primary undefined', options: { primary: undefined }, reason: valueReason },
    { label: 'unknown key', options: { primary: '#6750A4', extra: 1 }, reason: oneKeyReason },
    {
      label: 'symbol key',
      options: { primary: '#6750A4', [Symbol('extra')]: 1 },
      reason: oneKeyReason,
    },
    {
      label: 'non-enumerable extra key',
      options: Object.defineProperty({ primary: '#6750A4' }, 'hidden', { value: 1 }),
      reason: oneKeyReason,
    },
    { label: 'inherited primary', options: inheritedPrimary, reason: plainReason },
    { label: 'throwing getter', options: throwingGetter, reason: unsafeReason },
    { label: 'throwing ownKeys proxy', options: throwingOwnKeys, reason: unsafeReason },
    { label: 'throwing toString', options: throwingToString, reason: oneKeyReason },
    { label: 'long invalid input', options: longInput, reason: plainReason },
    { label: 'control characters in input', options: '\n\r\t#\u0000ABC', reason: plainReason },
    { label: 'internal whitespace', options: '  \u0000ab \u0000 cd  ', reason: plainReason },
  ];

  function expectedPreview(value: unknown): string {
    let text: string;
    try {
      text = String(value);
    } catch {
      return '<unprintable>';
    }
    return text
      .replace(/[\s\p{Cc}]/gu, ' ')
      .trim()
      .slice(0, 32);
  }

  for (const { label, options, reason } of invalid) {
    it(`rejects ${label} with INVALID_OPTIONS`, () => {
      let caught: unknown;
      try {
        generateAdaptiveHarmony(options);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ColorEngineError);
      expect(caught).toBeInstanceOf(Error);
      const err = caught as ColorEngineError;
      expect(err.name).toBe('ColorEngineError');
      expect(err.code).toBe('INVALID_OPTIONS');
      expect(err.message).toBe(`${reason} (got: ${expectedPreview(options)}).`);
      expect(err.message.length).toBeLessThan(reason.length + 45);
      const tried = tryGenerateAdaptiveHarmony(options);
      expect(tried.ok).toBe(false);
      if (!tried.ok) {
        expect(tried.error).toBeInstanceOf(ColorEngineError);
        expect(tried.error.code).toBe('INVALID_OPTIONS');
        expect(tried.error.message).toBe(err.message);
      }
    });
  }
});

describe('INVALID_PRIMARY', () => {
  const cases: Array<{ label: string; primary: unknown; parseCode: string }> = [
    { label: 'non-string', primary: 1234, parseCode: 'NOT_A_STRING' },
    { label: 'empty string', primary: '', parseCode: 'EMPTY_INPUT' },
    { label: 'missing hash', primary: '6750A4', parseCode: 'MISSING_HASH' },
    { label: 'invalid length', primary: '#12345', parseCode: 'INVALID_LENGTH' },
    { label: 'invalid character', primary: '#GGGGGG', parseCode: 'INVALID_CHARACTER' },
  ];

  for (const { label, primary, parseCode } of cases) {
    it(`maps ${label} to ${parseCode}`, () => {
      let caught: unknown;
      try {
        generateAdaptiveHarmony({ primary });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ColorEngineError);
      const err = caught as ColorEngineError;
      expect(err.code).toBe('INVALID_PRIMARY');
      expect(err.parseCode).toBe(parseCode);
      expect(err.message).toContain(parseCode);
      const tried = tryGenerateAdaptiveHarmony({ primary });
      expect(tried.ok).toBe(false);
      if (!tried.ok) {
        expect(tried.error.code).toBe('INVALID_PRIMARY');
        expect(tried.error.parseCode).toBe(parseCode);
      }
    });
  }
});

describe('result shape', () => {
  it('returns deep-frozen plain data for #6750A4', () => {
    const result = generateAdaptiveHarmony({ primary: '#6750A4' });
    expect(result).toEqual({
      mode: 'adaptive-harmony',
      primary: {
        input: '#6750A4',
        normalized: '#6750A4',
        assignedShade: 700,
        oklch: {
          l: 0.495521,
          c: 0.130457,
          h: 293.7091,
        },
        isAchromatic: false,
      },
      shades: {
        50: '#F5F3FF',
        100: '#ECE8FF',
        200: '#DDD5FF',
        300: '#CBBEFF',
        400: '#B4A0F8',
        500: '#9D85E7',
        600: '#836AC9',
        700: '#6750A4',
        800: '#473378',
        900: '#29184C',
        950: '#14082D',
      },
      metadata: {
        colorSpace: 'OKLCH',
        algorithmVersion: ALGORITHM_VERSION,
        warnings: [],
      },
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.primary)).toBe(true);
    expect(Object.isFrozen(result.primary.oklch)).toBe(true);
    expect(Object.isFrozen(result.shades)).toBe(true);
    expect(Object.isFrozen(result.metadata)).toBe(true);
    expect(Object.isFrozen(result.metadata.warnings)).toBe(true);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(parseHex('#6750A4').ok).toBe(true);
  });

  it('preserves the caller input string and assigned shade for short hex', () => {
    const result = generateAdaptiveHarmony({ primary: '#fff' });
    expect(result.primary.input).toBe('#fff');
    expect(result.primary.normalized).toBe('#FFFFFF');
    expect(result.primary.assignedShade).toBe(50);
    expect(result.primary.isAchromatic).toBe(true);
    expect(result.shades[50]).toBe('#FFFFFF');
    expect(tryGenerateAdaptiveHarmony({ primary: '#fff' })).toEqual({ ok: true, value: result });
  });
});

describe('validation failures and internal errors', () => {
  it('throws SCALE_VALIDATION_FAILED carrying frozen error issues', () => {
    const errors: ScaleIssue[] = [
      { code: 'ANCHOR_NOT_EXACT', severity: 'error', shade: 500, message: 'bad anchor', value: 1 },
    ];
    useStub(() => ({ ok: false, errors, warnings: [] }));
    try {
      let caught: unknown;
      try {
        generateAdaptiveHarmony({ primary: '#6750A4' });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ColorEngineError);
      const err = caught as ColorEngineError;
      expect(err.code).toBe('SCALE_VALIDATION_FAILED');
      expect(err.issues).toEqual(errors);
      expect(Object.isFrozen(err.issues)).toBe(true);
      expect(Object.isFrozen(err.issues?.[0])).toBe(true);
      expect(err.message).toContain('1 error');
      const tried = tryGenerateAdaptiveHarmony({ primary: '#6750A4' });
      expect(tried.ok).toBe(false);
      if (!tried.ok) {
        expect(tried.error.code).toBe('SCALE_VALIDATION_FAILED');
        expect(tried.error.issues).toEqual(errors);
      }
    } finally {
      useStub(undefined);
    }
  });

  it('maps validation warning issues into frozen plain-data warnings', () => {
    const stubShades: [Shade, Shade] = [50, 100];
    const warnings: ScaleIssue[] = [
      {
        code: 'HUE_DRIFT',
        severity: 'warning',
        shade: 300,
        message: 'drift',
        value: 6.1234567,
        limit: 5,
      },
      {
        code: 'STEP_RATIO',
        severity: 'warning',
        message: 'ratio',
        value: 5,
        limit: 4,
        shades: stubShades,
      },
      { code: 'MIN_LIGHTNESS_STEP', severity: 'warning', message: 'bare' },
    ];
    useStub(() => ({ ok: true, errors: [], warnings }));
    try {
      const result = generateAdaptiveHarmony({ primary: '#6750A4' });
      expect(result.metadata.warnings).toEqual([
        { code: 'HUE_DRIFT', shade: 300, message: 'drift', value: 6.123457, limit: 5 },
        {
          code: 'STEP_RATIO',
          shade: null,
          message: 'ratio',
          value: 5,
          limit: 4,
          shades: [50, 100],
        },
        { code: 'MIN_LIGHTNESS_STEP', shade: null, message: 'bare' },
      ]);
      expect(Object.keys(result.metadata.warnings[2] ?? {})).toEqual(['code', 'shade', 'message']);
      expect(Object.isFrozen(result.metadata.warnings)).toBe(true);
      expect(Object.isFrozen(result.metadata.warnings[0])).toBe(true);
      expect(Object.isFrozen(result.metadata.warnings[1])).toBe(true);
      expect(Object.isFrozen(result.metadata.warnings[1]?.shades)).toBe(true);
      expect(result.metadata.warnings[1]?.shades).not.toBe(stubShades);
    } finally {
      useStub(undefined);
    }
  });

  it('rounds public primary oklch (l/c 6dp, h 4dp, hue >= 360 becomes 0)', () => {
    useStub(() => ({ ok: true, errors: [], warnings: [] }));
    useAnalysisStub((parsed) => ({
      oklch: { l: 0.49552085, c: 0.0000004, h: 359.99997 },
      isAchromatic: false,
      inGamut: true,
      rgb: (parsed as { rgb: unknown }).rgb,
    }));
    try {
      const result = generateAdaptiveHarmony({ primary: '#6750A4' });
      expect(result.primary.oklch).toEqual({ l: 0.495521, c: 0, h: 0 });
      // isAchromatic comes from the unrounded analysis, not the rounded c=0.
      expect(result.primary.isAchromatic).toBe(false);
    } finally {
      useAnalysisStub(undefined);
      useStub(undefined);
    }
  });

  it('keeps a hue that rounds to just under 360', () => {
    useStub(() => ({ ok: true, errors: [], warnings: [] }));
    useAnalysisStub((parsed) => ({
      oklch: { l: 0.12345649, c: 0.13045663, h: 359.99994 },
      isAchromatic: false,
      inGamut: true,
      rgb: (parsed as { rgb: unknown }).rgb,
    }));
    try {
      const result = generateAdaptiveHarmony({ primary: '#6750A4' });
      expect(result.primary.oklch).toEqual({ l: 0.123456, c: 0.130457, h: 359.9999 });
    } finally {
      useAnalysisStub(undefined);
      useStub(undefined);
    }
  });

  it('wraps unexpected exceptions as INTERNAL_ERROR with cause', () => {
    const boom = new Error('unexpected');
    useStub(() => {
      throw boom;
    });
    try {
      let caught: unknown;
      try {
        generateAdaptiveHarmony({ primary: '#6750A4' });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ColorEngineError);
      const err = caught as ColorEngineError;
      expect(err.code).toBe('INTERNAL_ERROR');
      expect(err.message).toBe('Unexpected failure while generating the adaptive harmony scale.');
      expect(err.cause).toBe(boom);
      const tried = tryGenerateAdaptiveHarmony({ primary: '#6750A4' });
      expect(tried.ok).toBe(false);
      if (!tried.ok) {
        expect(tried.error.code).toBe('INTERNAL_ERROR');
        expect(tried.error.message).toBe(
          'Unexpected failure while generating the adaptive harmony scale.',
        );
        expect(tried.error.cause).toBe(boom);
      }
    } finally {
      useStub(undefined);
    }
  });
});

describe('ColorEngineError', () => {
  it('supports default options, cause, parseCode and issues', () => {
    const plain = new ColorEngineError('INVALID_OPTIONS', 'bad options');
    expect(plain.issues).toBeUndefined();
    expect(plain.parseCode).toBeUndefined();
    expect(plain.cause).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(plain, 'issues')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(plain, 'parseCode')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(plain, 'cause')).toBe(false);

    const cause = new RangeError('cause');
    const withCause = new ColorEngineError('INTERNAL_ERROR', 'internal', { cause });
    expect(withCause.cause).toBe(cause);

    const withParse = new ColorEngineError('INVALID_PRIMARY', 'primary', {
      parseCode: 'MISSING_HASH',
    });
    expect(withParse.parseCode).toBe('MISSING_HASH');

    const issue: ScaleIssue = { code: 'HUE_DRIFT', severity: 'warning', message: 'drift' };
    const withIssues = new ColorEngineError('SCALE_VALIDATION_FAILED', 'failed', {
      issues: [issue],
    });
    expect(withIssues.issues).toEqual([issue]);
    expect(withIssues.issues?.[0]).not.toBe(issue);

    const pair: [Shade, Shade] = [200, 300];
    const withShades: ScaleIssue = {
      code: 'MIN_LIGHTNESS_STEP',
      severity: 'warning',
      shade: 300,
      message: 'step',
      value: 0.019,
      limit: 0.02,
      shades: pair,
    };
    const withPair = new ColorEngineError('SCALE_VALIDATION_FAILED', 'failed', {
      issues: [withShades],
    });
    expect(withPair.issues).toEqual([withShades]);
    expect(withPair.issues?.[0]?.shades).toEqual([200, 300]);
    expect(withPair.issues?.[0]?.shades).not.toBe(pair);
    expect(Object.isFrozen(withPair.issues?.[0]?.shades)).toBe(true);
  });
});
