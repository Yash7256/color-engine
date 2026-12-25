import { describe, expect, it } from 'vitest';

import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import {
  hexToOklch,
  linearToSrgb,
  oklchToHex,
  srgbToLinear,
} from '../../src/core/color-conversion';
import type { LinearRgb, OKLCH, ParsedHex, Rgb255 } from '../../src/core/color-types';

function show(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    return JSON.stringify(value, (_key, nested) =>
      typeof nested === 'number' ? String(nested) : nested,
    );
  }
  return String(value);
}

function observe(label: string, input: string, action: () => unknown): string[] {
  try {
    return [label, input, `return ${show(action())}`];
  } catch (error) {
    return [
      label,
      input,
      `THROW ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`,
    ];
  }
}

const domainRows: string[][] = [];

describe('Stage 2 acceptance audit', () => {
  describe('7. out-of-domain behavior (observational; no assertions)', () => {
    it('prints what conversion functions do today for non-finite and out-of-domain input', () => {
      domainRows.push(['function', 'input', 'today']);
      const oklchCases: Array<[string, OKLCH]> = [
        ['NaN', { l: Number.NaN, c: 0.1, h: 0 }],
        ['Infinity', { l: 0.5, c: Number.POSITIVE_INFINITY, h: 0 }],
        ['negative chroma', { l: 0.5, c: -0.1, h: 20 }],
        ['l below 0', { l: -0.5, c: 0.1, h: 20 }],
        ['l above 1', { l: 1.5, c: 0.1, h: 20 }],
        ['h outside [0,360)', { l: 0.5, c: 0.1, h: 400 }],
        ['h = 360', { l: 0.5, c: 0.1, h: 360 }],
        ['h negative', { l: 0.5, c: 0.1, h: -30 }],
      ];
      for (const [label, input] of oklchCases) {
        domainRows.push(observe('oklchToHex', label, () => oklchToHex(input)));
      }

      const rgbCases: Array<[string, Rgb255 | LinearRgb]> = [
        ['NaN channel', { r: Number.NaN, g: 0, b: 0 }],
        ['out-of-range', { r: -1, g: 300, b: 0 }],
      ];
      for (const [label, input] of rgbCases) {
        domainRows.push(observe('srgbToLinear', label, () => srgbToLinear(input as Rgb255)));
        domainRows.push(observe('linearToSrgb', label, () => linearToSrgb(input as LinearRgb)));
      }

      const malformed: ParsedHex[] = [
        {} as ParsedHex,
        { input: '#fff', rgb: null as unknown as Rgb255, normalized: '#FFFFFF' },
        { input: '#fff', rgb: { r: Number.NaN, g: 0, b: 0 }, normalized: '#FFFFFF' },
      ];
      malformed.forEach((input, index) => {
        domainRows.push(
          observe('analyzePrimary', `malformed #${index + 1}: ${show(input)}`, () =>
            analyzePrimary(input),
          ),
        );
      });

      const widthFn = Math.max(...domainRows.map((row) => row[0]?.length ?? 0));
      const widthInput = Math.max(...domainRows.map((row) => row[1]?.length ?? 0));
      const widthResult = Math.max(...domainRows.map((row) => row[2]?.length ?? 0));
      const table = domainRows.map(
        (row) =>
          `${(row[0] ?? '').padEnd(widthFn)} | ${(row[1] ?? '').padEnd(widthInput)} | ${(row[2] ?? '').padEnd(widthResult)}`,
      );
      console.log(
        `\nOUT-OF-DOMAIN BEHAVIOR (today; reported, not asserted)\n${table.join('\n')}\n`,
      );
    });
  });

  describe('8. purity and immutability', () => {
    it('accepts frozen inputs and never mutates them', () => {
      const frozenRgb = Object.freeze({ r: 103, g: 80, b: 164 });
      const frozenLch = Object.freeze({ l: 0.496, c: 0.13, h: 294 });
      const frozenParsed = Object.freeze({
        input: '#6750a4',
        normalized: '#6750A4',
        rgb: frozenRgb,
      });

      expect(() => srgbToLinear(frozenRgb)).not.toThrow();
      expect(() => linearToSrgb(frozenLch as unknown as LinearRgb)).not.toThrow();
      expect(() => oklchToHex(frozenLch)).not.toThrow();
      expect(() => analyzePrimary(frozenParsed)).not.toThrow();
      expect(() => hexToOklch('#6750a4')).not.toThrow();

      expect(frozenRgb).toEqual({ r: 103, g: 80, b: 164 });
      expect(frozenLch).toEqual({ l: 0.496, c: 0.13, h: 294 });
      expect(oklchToHex(frozenLch)).toBe('#6750A4');
      expect(frozenParsed.rgb).toBe(frozenRgb);
    });

    it('returns fresh objects on every call', () => {
      const rgb = { r: 103, g: 80, b: 164 };
      const firstLinear = srgbToLinear(rgb);
      const secondLinear = srgbToLinear(rgb);
      expect(firstLinear).not.toBe(rgb);
      expect(firstLinear).not.toBe(secondLinear);
      firstLinear.r = 0;
      expect(secondLinear.r).toBeCloseTo(0.135633, 6);

      const lch: OKLCH = { l: 0.5, c: 0.1, h: 200 };
      const firstAnalysis = analyzePrimary({
        input: '#6750a4',
        normalized: '#6750A4',
        rgb: { r: 103, g: 80, b: 164 },
      });
      const secondAnalysis = analyzePrimary({
        input: '#6750a4',
        normalized: '#6750A4',
        rgb: { r: 103, g: 80, b: 164 },
      });
      expect(firstAnalysis).not.toBe(secondAnalysis);
      expect(firstAnalysis.oklch).not.toBe(secondAnalysis.oklch);
      expect(firstAnalysis.rgb).not.toBe(secondAnalysis.rgb);
      firstAnalysis.oklch.l = 0;
      firstAnalysis.rgb.r = 0;
      expect(secondAnalysis.oklch.l).toBeCloseTo(0.496, 3);
      expect(secondAnalysis.rgb.r).toBe(103);
      console.log(
        `analyzePrimary result, oklch and rgb are fresh: ${firstAnalysis.rgb !== secondAnalysis.rgb}`,
      );
      expect(Number.isFinite(lch.l)).toBe(true);
    });

    it('is deterministic on repeat calls', () => {
      const hex = '#6750A4';
      const first = hexToOklch(hex);
      const second = hexToOklch(hex);
      expect(first).toEqual(second);
      if (first.ok && second.ok) {
        expect(oklchToHex(first.value)).toBe(oklchToHex(second.value));
        const a = analyzePrimary({
          input: hex,
          normalized: hex,
          rgb: { r: 103, g: 80, b: 164 },
        });
        const b = analyzePrimary({
          input: hex,
          normalized: hex,
          rgb: { r: 103, g: 80, b: 164 },
        });
        expect(a).toEqual(b);
      }
    });
  });
});
