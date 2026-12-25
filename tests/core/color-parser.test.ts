import { describe, expect, it } from 'vitest';

import {
  COLOR_ERROR_MESSAGES as CORE_ERROR_MESSAGES,
  parseHex as parseHexFromCore,
} from '../../src/core';
import { COLOR_ERROR_MESSAGES, type ColorErrorCode } from '../../src/core/color-errors';
import { parseHex } from '../../src/core/color-parser';
import type { ParsedHex, Result } from '../../src/core/color-types';
import type { ColorError } from '../../src/core/color-errors';

const HEX_DIGITS = '0123456789abcdef';

interface AcceptedCase {
  input: string;
  normalized: string;
  rgb: { r: number; g: number; b: number };
}

interface RejectedCase {
  input: unknown;
  code: ColorErrorCode;
}

const acceptedCases: AcceptedCase[] = [
  { input: '#6750A4', normalized: '#6750A4', rgb: { r: 103, g: 80, b: 164 } },
  { input: '#6750a4', normalized: '#6750A4', rgb: { r: 103, g: 80, b: 164 } },
  { input: '#f60', normalized: '#FF6600', rgb: { r: 255, g: 102, b: 0 } },
  { input: '#aBc', normalized: '#AABBCC', rgb: { r: 170, g: 187, b: 204 } },
  { input: '#000', normalized: '#000000', rgb: { r: 0, g: 0, b: 0 } },
  { input: '#FFF', normalized: '#FFFFFF', rgb: { r: 255, g: 255, b: 255 } },
];

const rejectedCases: RejectedCase[] = [
  { input: '6750A4', code: 'MISSING_HASH' },
  { input: '#GG50A4', code: 'INVALID_CHARACTER' },
  { input: '#G12', code: 'INVALID_CHARACTER' },
  { input: '#1G2', code: 'INVALID_CHARACTER' },
  { input: '#12G', code: 'INVALID_CHARACTER' },
  { input: '#GGG', code: 'INVALID_CHARACTER' },
  { input: '#G6750A', code: 'INVALID_CHARACTER' },
  { input: '#6G50A4', code: 'INVALID_CHARACTER' },
  { input: '#6750AG', code: 'INVALID_CHARACTER' },
  { input: '#GGGGGG', code: 'INVALID_CHARACTER' },
  { input: '#12345', code: 'INVALID_LENGTH' },
  { input: '#abcd', code: 'INVALID_LENGTH' },
  { input: '#6750A4FF', code: 'INVALID_LENGTH' },
  { input: ' #6750A4', code: 'MISSING_HASH' },
  { input: '#6750A4 ', code: 'INVALID_LENGTH' },
  { input: '#', code: 'INVALID_LENGTH' },
  { input: '##6750A4', code: 'INVALID_LENGTH' },
  { input: '', code: 'EMPTY_INPUT' },
  { input: null, code: 'NOT_A_STRING' },
  { input: undefined, code: 'NOT_A_STRING' },
  { input: 0x6750a4, code: 'NOT_A_STRING' },
  { input: {}, code: 'NOT_A_STRING' },
  { input: '#\uFF11\uFF12\uFF13', code: 'INVALID_CHARACTER' },
  { input: '\t#6750A4', code: 'MISSING_HASH' },
  { input: '#6750 A4', code: 'INVALID_LENGTH' },
  { input: '#67\n50A4', code: 'INVALID_LENGTH' },
  { input: '#ffff', code: 'INVALID_LENGTH' },
  { input: '#1234567', code: 'INVALID_LENGTH' },
  { input: new String('#6750A4'), code: 'NOT_A_STRING' },
  { input: [], code: 'NOT_A_STRING' },
  { input: true, code: 'NOT_A_STRING' },
  { input: NaN, code: 'NOT_A_STRING' },
  { input: 1n, code: 'NOT_A_STRING' },
  { input: Symbol('hex'), code: 'NOT_A_STRING' },
  { input: () => '#6750A4', code: 'NOT_A_STRING' },
];

function expectOk(result: Result<ParsedHex, ColorError>): ParsedHex {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected ok, got ${result.error.code}`);
  }
  return result.value;
}

function expectError(result: Result<ParsedHex, ColorError>): ColorError {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected an error result');
  }
  return result.error;
}

function nibblePair(digit: string): number {
  return Number.parseInt(digit + digit, 16);
}

function expectIdempotent(value: ParsedHex): void {
  const reparsed = expectOk(parseHex(value.normalized));
  expect(reparsed.normalized).toBe(value.normalized);
  expect(reparsed.rgb).toEqual(value.rgb);
  expect(reparsed.input).toBe(value.normalized);
}

describe('parseHex', () => {
  describe('valid input', () => {
    for (const testCase of acceptedCases) {
      it(`accepts ${JSON.stringify(testCase.input)} and normalizes it`, () => {
        const value = expectOk(parseHex(testCase.input));

        expect(value.input).toBe(testCase.input);
        expect(value.normalized).toBe(testCase.normalized);
        expect(value.rgb).toEqual(testCase.rgb);
        expectIdempotent(value);
      });
    }

    it('parses all 4096 short hex values', () => {
      for (const a of HEX_DIGITS) {
        for (const b of HEX_DIGITS) {
          for (const c of HEX_DIGITS) {
            const input = `#${a}${b}${c}`;
            const value = expectOk(parseHex(input));

            expect(value.input).toBe(input);
            expect(value.normalized).toBe(
              `#${a.toUpperCase()}${a.toUpperCase()}${b.toUpperCase()}${b.toUpperCase()}${c.toUpperCase()}${c.toUpperCase()}`,
            );
            expect(value.rgb).toEqual({
              r: nibblePair(a),
              g: nibblePair(b),
              b: nibblePair(c),
            });
            expectIdempotent(value);
          }
        }
      }
    });
  });

  describe('invalid input', () => {
    for (const testCase of rejectedCases) {
      it(`rejects ${String(testCase.input)} with ${testCase.code}`, () => {
        const error = expectError(parseHex(testCase.input));

        expect(error.code).toBe(testCase.code);
        expect(error.message).toBe(COLOR_ERROR_MESSAGES[testCase.code]);
        expect(error.message.length).toBeGreaterThan(0);
      });
    }

    it('checks length before characters', () => {
      expect(expectError(parseHex('#GGGG')).code).toBe('INVALID_LENGTH');
      expect(expectError(parseHex('#G')).code).toBe('INVALID_LENGTH');
      expect(expectError(parseHex('#GGG')).code).toBe('INVALID_CHARACTER');
    });

    it('provides a message for every error code', () => {
      const codes: ColorErrorCode[] = [
        'NOT_A_STRING',
        'EMPTY_INPUT',
        'MISSING_HASH',
        'INVALID_LENGTH',
        'INVALID_CHARACTER',
      ];

      for (const code of codes) {
        expect(COLOR_ERROR_MESSAGES[code]).toBe(CORE_ERROR_MESSAGES[code]);
        expect(COLOR_ERROR_MESSAGES[code]).toBeTypeOf('string');
      }
    });
  });

  describe('public entry point', () => {
    it('is exported from src/core', () => {
      expect(parseHexFromCore('#f60')).toEqual(parseHex('#f60'));
      expect(parseHexFromCore('#GG50A4')).toEqual(parseHex('#GG50A4'));
    });

    it('never throws for any input', () => {
      const inputs: unknown[] = [
        ...acceptedCases.map((testCase) => testCase.input),
        ...rejectedCases.map((testCase) => testCase.input),
        new Date(),
        Object.create(null),
        new Proxy(
          {},
          {
            get() {
              throw new Error('Parser must not inspect unknown objects');
            },
          },
        ),
      ];

      for (const input of inputs) {
        expect(() => parseHex(input)).not.toThrow();
        expect(() => parseHexFromCore(input)).not.toThrow();
      }
    });
  });

  describe('safety', () => {
    it('rejects million- and ten-million-digit inputs in under 50 ms', () => {
      for (const length of [1_000_000, 10_000_000]) {
        const input = `#${'A'.repeat(length)}`;
        const start = performance.now();
        let parsed: Result<ParsedHex, ColorError> | undefined;
        expect(() => {
          parsed = parseHex(input);
        }).not.toThrow();
        const elapsed = performance.now() - start;

        const result = parsed as Result<ParsedHex, ColorError>;
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('INVALID_LENGTH');
        }
        expect(elapsed).toBeLessThan(50);
        console.log(
          `safety: ${length} digits after '#' -> INVALID_LENGTH in ${elapsed.toFixed(3)} ms`,
        );
      }
    }, 20_000);
  });

  describe('near-valid fuzz', () => {
    const FUZZ_SEED = 0x5eeda11;
    const HEX = '0123456789abcdefABCDEF';
    const EDIT_POOL = `${HEX}#GgZz \t\n\uFF03\u0410\u0661\u200B\uFEFF\u00A0\u0000`;
    const HEX_CHARS = [...HEX];
    const EDIT_CHARS = [...EDIT_POOL];
    const CASE_CHARS = [...'aA'];
    const LOOKALIKES: Record<string, string> = {
      '0': '\uFF10',
      '1': '\uFF11',
      '2': '\uFF12',
      '3': '\uFF13',
      '4': '\uFF14',
      '5': '\uFF15',
      '6': '\uFF16',
      '7': '\uFF17',
      '8': '\uFF18',
      '9': '\uFF19',
      a: '\u0430',
      b: '\u0432',
      c: '\u0441',
      d: '\u0434',
      e: '\u0435',
      f: '\u0444',
      A: '\u0410',
      B: '\u0412',
      C: '\u0421',
      D: '\u0414',
      E: '\u0415',
      F: '\u0424',
    };
    const LOOKALIKE_VALUES = Object.values(LOOKALIKES);

    type Outcome =
      | { kind: 'ok'; normalized: string; r: number; g: number; b: number }
      | { kind: 'error'; code: ColorErrorCode };

    /** Independent reference: plain regex plus whole-value parseInt bit shifts. */
    function referenceParse(input: unknown): Outcome {
      if (typeof input !== 'string') {
        return { kind: 'error', code: 'NOT_A_STRING' };
      }
      if (input.length === 0) {
        return { kind: 'error', code: 'EMPTY_INPUT' };
      }
      if (input.charAt(0) !== '#') {
        return { kind: 'error', code: 'MISSING_HASH' };
      }
      const digits = input.slice(1);
      if (digits.length !== 3 && digits.length !== 6) {
        return { kind: 'error', code: 'INVALID_LENGTH' };
      }
      if (!/^[0-9a-fA-F]*$/.test(digits)) {
        return { kind: 'error', code: 'INVALID_CHARACTER' };
      }
      const value = Number.parseInt(digits, 16);
      if (digits.length === 3) {
        return {
          kind: 'ok',
          normalized: `#${digits
            .toUpperCase()
            .split('')
            .map((digit) => digit + digit)
            .join('')}`,
          r: ((value >> 8) & 0xf) * 17,
          g: ((value >> 4) & 0xf) * 17,
          b: (value & 0xf) * 17,
        };
      }
      return {
        kind: 'ok',
        normalized: `#${digits.toUpperCase()}`,
        r: (value >> 16) & 0xff,
        g: (value >> 8) & 0xff,
        b: value & 0xff,
      };
    }

    function random(seed: { value: number }): number {
      seed.value = (seed.value + 0x6d2b79f5) | 0;
      let t = Math.imul(seed.value ^ (seed.value >>> 15), 1 | seed.value);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    function pick<T>(items: readonly T[], seed: { value: number }): T {
      return items[Math.floor(random(seed) * items.length)] as T;
    }

    function singleEdit(input: string, seed: { value: number }): string {
      const position = Math.floor(random(seed) * input.length);
      const operation = Math.floor(random(seed) * 5);
      switch (operation) {
        case 0: // insert
          return `${input.slice(0, position)}${pick(EDIT_CHARS, seed)}${input.slice(position)}`;
        case 1: // delete
          return `${input.slice(0, position)}${input.slice(position + 1)}`;
        case 2: // replace
          return `${input.slice(0, position)}${pick(EDIT_CHARS, seed)}${input.slice(position + 1)}`;
        case 3: {
          // case change (or swap a digit for a letter when no letter exists)
          const letters = [...input].flatMap((char, index) =>
            char !== char.toLowerCase() && char !== char.toUpperCase() ? [index] : [],
          );
          if (letters.length === 0) {
            return `${input.slice(0, position)}${pick(CASE_CHARS, seed)}${input.slice(position + 1)}`;
          }
          const target = pick(letters, seed);
          const char = input[target] as string;
          const flipped = char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase();
          return `${input.slice(0, target)}${flipped}${input.slice(target + 1)}`;
        }
        default: {
          // lookalike swap
          const char = input[position] as string;
          const lookalike = LOOKALIKES[char] ?? pick(LOOKALIKE_VALUES, seed);
          return `${input.slice(0, position)}${lookalike}${input.slice(position + 1)}`;
        }
      }
    }

    it('agrees with the reference on 1M seeded near-valid edits', () => {
      console.log(`near-valid fuzz seed: ${FUZZ_SEED} (0x${FUZZ_SEED.toString(16)})`);
      const seed = { value: FUZZ_SEED };
      const counts = new Map<string, number>();
      let disagreements = 0;
      let firstDisagreement: string | null = null;

      for (let iteration = 0; iteration < 1_000_000; iteration += 1) {
        const digitsLength = random(seed) < 0.5 ? 3 : 6;
        let valid = '#';
        for (let index = 0; index < digitsLength; index += 1) {
          valid += pick(HEX_CHARS, seed);
        }
        const input = singleEdit(valid, seed);

        const expected = referenceParse(input);
        const result = parseHex(input);
        let actual: Outcome;
        if (result.ok) {
          actual = {
            kind: 'ok',
            normalized: result.value.normalized,
            r: result.value.rgb.r,
            g: result.value.rgb.g,
            b: result.value.rgb.b,
          };
        } else {
          actual = { kind: 'error', code: result.error.code };
        }

        const key = actual.kind === 'ok' ? 'OK' : actual.code;
        counts.set(key, (counts.get(key) ?? 0) + 1);

        if (JSON.stringify(expected) !== JSON.stringify(actual)) {
          disagreements += 1;
          if (firstDisagreement === null) {
            firstDisagreement = `${JSON.stringify(input)}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
          }
        }
      }

      console.log(
        `near-valid fuzz outcomes: ${[...counts]
          .sort()
          .map(([key, value]) => `${key}=${value}`)
          .join(' ')}`,
      );
      expect(disagreements).toBe(0);
      if (firstDisagreement !== null) {
        throw new Error(`First disagreement: ${firstDisagreement}`);
      }
    }, 60_000);
  });
});
