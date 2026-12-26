import { describe, expect, it, vi } from 'vitest';
import { ColorEngineError } from '../../src/adaptive-harmony/errors';
import { generateAdaptiveHarmony } from '../../src/index';
import { generateAdaptivePalette, tryGenerateAdaptivePalette } from '../../src/palette/index';
import { mulberry32 } from '../../scripts/audit/audit-stage5-lib';

const stubs = vi.hoisted(() => ({
  generateAdaptiveHarmony: undefined as ((...args: unknown[]) => unknown) | undefined,
}));

vi.mock('../../src/adaptive-harmony/entry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/adaptive-harmony/entry')>();
  return {
    ...actual,
    generateAdaptiveHarmony: (
      ...args: Parameters<typeof actual.generateAdaptiveHarmony>
    ): unknown =>
      stubs.generateAdaptiveHarmony
        ? stubs.generateAdaptiveHarmony(...args)
        : actual.generateAdaptiveHarmony(...args),
  };
});

function useGenerateStub(fn: ((...args: unknown[]) => unknown) | undefined): void {
  stubs.generateAdaptiveHarmony = fn;
}

const tableRows: Array<{ primary: string; hex: string }> = [
  { primary: '#6750A4', hex: '#7D4D82' },
  { primary: '#3B82F6', hex: '#886EEB' },
  { primary: '#E50914', hex: '#B06522' },
  { primary: '#1DB954', hex: '#3AB19C' },
  { primary: '#FF9900', hex: '#CAAC31' },
  { primary: '#FFFF00', hex: '#55CD32' },
  { primary: '#4A154B', hex: '#833756' },
  { primary: '#7D8C82', hex: '#7E8B89' },
];

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

describe('generateAdaptivePalette', () => {
  it('(a) primary role deep-equals the plain engine result for 20 fixtures', () => {
    const fixtures = [
      '#6750A4',
      '#EF4444',
      '#F59E0B',
      '#84CC16',
      '#22C55E',
      '#06B6D4',
      '#6366F1',
      '#EC4899',
      '#64748B',
      '#808080',
      '#FFFFFF',
      '#000000',
      '#FFFF00',
      '#0000FF',
      '#00FF00',
      '#FF0000',
      '#7D8C82',
      '#F0F7F2',
      '#0E1310',
      '#4A154B',
    ];
    expect(fixtures).toHaveLength(20);
    for (const primary of fixtures) {
      const palette = generateAdaptivePalette({ primary });
      expect(palette.roles.primary).toEqual(generateAdaptiveHarmony({ primary }));
    }
  });

  it('(b) secondary base HEX is within 1 per channel of the reference table', () => {
    for (const row of tableRows) {
      const palette = generateAdaptivePalette({ primary: row.primary });
      const base = palette.roles.secondary.shades[palette.roles.secondary.primary.assignedShade];
      for (let i = 0; i < 3; i += 1) {
        expect(Math.abs(channel(base, i) - channel(row.hex, i))).toBeLessThanOrEqual(1);
      }
    }
  });

  it('(c) result is deeply frozen and JSON-safe', () => {
    const palette = generateAdaptivePalette({ primary: '#6750A4' });
    expect(Object.isFrozen(palette)).toBe(true);
    expect(Object.isFrozen(palette.roles)).toBe(true);
    expect(Object.isFrozen(palette.roles.secondary)).toBe(true);
    expect(Object.isFrozen(palette.roles.secondary.derivation)).toBe(true);
    expect(Object.isFrozen(palette.roles.secondary.shades)).toBe(true);
    expect(Object.isFrozen(palette.metadata)).toBe(true);
    expect(Object.isFrozen(palette.metadata.warnings)).toBe(true);
    const mutable = palette.roles.secondary.shades as unknown as Record<string, unknown>;
    expect(() => {
      mutable['500'] = '#000000';
    }).toThrowError(TypeError);
    expect(JSON.parse(JSON.stringify(palette)) as unknown).toEqual(palette);
  });

  it('(d) ccw direction gives intendedHue 263.71 for #6750A4', () => {
    const palette = generateAdaptivePalette({
      primary: '#6750A4',
      secondary: { direction: 'ccw' },
    });
    const intended = palette.roles.secondary.derivation.intendedHue;
    expect(intended).not.toBeNull();
    expect(Math.abs((intended as number) - 263.71)).toBeLessThanOrEqual(0.2);
  });

  it('(e) gray primary mirrors with exactly one PRIMARY_ACHROMATIC warning', () => {
    const palette = generateAdaptivePalette({ primary: '#808080' });
    expect(palette.roles.secondary.derivation.mirrored).toBe(true);
    expect(palette.metadata.warnings).toHaveLength(1);
    expect(palette.metadata.warnings[0]?.code).toBe('PRIMARY_ACHROMATIC');
    expect(palette.roles.secondary.shades).toEqual(palette.roles.primary.shades);
  });

  it('(f) #7D8C82 gives a ROLES_TOO_CLOSE warning', () => {
    const palette = generateAdaptivePalette({ primary: '#7D8C82' });
    expect(palette.metadata.warnings.map((warning) => warning.code)).toContain('ROLES_TOO_CLOSE');
  });

  it('(g) propagates INVALID_OPTIONS and INVALID_PRIMARY unchanged', () => {
    expect(() =>
      generateAdaptivePalette({ primary: '#6750A4', secondary: { angle: 14 } }),
    ).toThrowError(ColorEngineError);
    try {
      generateAdaptivePalette({ primary: '#6750A4', secondary: { angle: 14 } });
      expect.unreachable();
    } catch (error) {
      expect((error as ColorEngineError).code).toBe('INVALID_OPTIONS');
    }
    try {
      generateAdaptivePalette({ primary: '#GG0000' });
      expect.unreachable();
    } catch (error) {
      expect((error as ColorEngineError).code).toBe('INVALID_PRIMARY');
    }
  });

  it('(i) #RGB shorthand and case are equivalent to the long form', () => {
    const short = generateAdaptivePalette({ primary: '#f60' });
    const long = generateAdaptivePalette({ primary: '#FF6600' });
    expect(short.roles.primary.primary.normalized).toBe(long.roles.primary.primary.normalized);
    expect(short.roles.primary.shades).toEqual(long.roles.primary.shades);
    expect(short.roles.secondary.shades).toEqual(long.roles.secondary.shades);
    expect(short.roles.secondary.derivation).toEqual(long.roles.secondary.derivation);
  });

  it('(j) is deterministic with distinct object references', () => {
    const first = generateAdaptivePalette({ primary: '#6750A4' });
    const second = generateAdaptivePalette({ primary: '#6750A4' });
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.roles).not.toBe(second.roles);
  });

  it('wraps unexpected errors as INTERNAL_ERROR', () => {
    const boom = new RangeError('boom');
    useGenerateStub(() => {
      throw boom;
    });
    try {
      try {
        generateAdaptivePalette({ primary: '#6750A4' });
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(ColorEngineError);
        expect((error as ColorEngineError).code).toBe('INTERNAL_ERROR');
        expect((error as ColorEngineError).cause).toBe(boom);
      }
      const tried = tryGenerateAdaptivePalette({ primary: '#6750A4' });
      expect(tried.ok).toBe(false);
      if (!tried.ok) {
        expect(tried.error.code).toBe('INTERNAL_ERROR');
        expect(tried.error.cause).toBe(boom);
      }
    } finally {
      useGenerateStub(undefined);
    }
  });
});

describe('tryGenerateAdaptivePalette', () => {
  it('(h) mirrors error codes and never throws on 1000 seeded malformed inputs', () => {
    const rng = mulberry32(0x5ec0da);
    const junk: unknown[] = [
      null,
      undefined,
      42,
      'text',
      [],
      {},
      { primary: 42 },
      { primary: '#GG0000' },
      { primary: '#fff', secondary: 5 },
      { primary: '#fff', secondary: { angle: 14 } },
      { primary: '#fff', secondary: { direction: 'up' } },
      { primary: '#fff', extra: 1 },
      new Date(0),
    ];
    for (let i = 0; i < 1000; i += 1) {
      const index = Math.floor(rng() * junk.length);
      const outcome = tryGenerateAdaptivePalette(junk[index]);
      expect(typeof outcome.ok).toBe('boolean');
      if (outcome.ok) {
        expect(outcome.value.mode).toBe('adaptive-palette');
      } else {
        expect(outcome.error).toBeInstanceOf(ColorEngineError);
      }
    }
  });

  it('returns ok:true with the same value as the throwing variant', () => {
    const outcome = tryGenerateAdaptivePalette({ primary: '#6750A4' });
    expect(outcome).toEqual({ ok: true, value: generateAdaptivePalette({ primary: '#6750A4' }) });
  });
});
