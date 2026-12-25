import { afterAll, describe, expect, it } from 'vitest';

import { COLOR_ERROR_MESSAGES, type ColorErrorCode } from '../../src/core/color-errors';
import { parseHex, type ParseHexResult } from '../../src/core/color-parser';

interface HostileCase {
  label: string;
  input: unknown;
  code: ColorErrorCode;
}

function escapeForTable(value: string): string {
  const escaped = value
    .replace(/\\/gu, '\\\\')
    .replace(/\r/gu, '\\r')
    .replace(/\n/gu, '\\n')
    .replace(/\t/gu, '\\t')
    .split('\u0000')
    .join('\\0')
    .replace(/\u00a0/gu, '\\u00A0')
    .replace(/\u200b/gu, '\\u200B')
    .replace(/\ufeff/gu, '\\uFEFF');
  if (escaped.length > 60) {
    return `${escaped.slice(0, 40)}…[len=${value.length}]`;
  }
  return escaped;
}

function displayInput(value: unknown): string {
  if (typeof value === 'string') {
    return escapeForTable(value);
  }
  if (typeof value === 'symbol') {
    return String(value);
  }
  if (typeof value === 'function') {
    return 'function () { … }';
  }
  if (typeof value === 'bigint') {
    return `${value.toString()}n`;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

const hostileCases: HostileCase[] = [
  { label: 'full-width hash', input: '\uFF03FFF', code: 'MISSING_HASH' },
  { label: 'Cyrillic А', input: '#6750\u04104', code: 'INVALID_CHARACTER' },
  { label: 'Arabic-Indic digits', input: '#\u0661\u0662\u0663', code: 'INVALID_CHARACTER' },
  { label: 'leading zero-width space', input: '\u200B#FFF', code: 'MISSING_HASH' },
  { label: 'embedded zero-width space', input: '#\u200BFF', code: 'INVALID_CHARACTER' },
  { label: 'trailing zero-width space', input: '#FFF\u200B', code: 'INVALID_LENGTH' },
  { label: 'BOM prefix', input: '\uFEFF#FFF', code: 'MISSING_HASH' },
  { label: 'leading NUL', input: '\u0000#FFF', code: 'MISSING_HASH' },
  { label: 'embedded NUL', input: '#F\u0000F', code: 'INVALID_CHARACTER' },
  { label: 'trailing newline', input: '#FFF\n', code: 'INVALID_LENGTH' },
  { label: 'trailing CRLF', input: '#FFF\r\n', code: 'INVALID_LENGTH' },
  { label: 'trailing tab', input: '#FFF\t', code: 'INVALID_LENGTH' },
  { label: 'leading NBSP', input: '\u00A0#FFF', code: 'MISSING_HASH' },
  { label: 'trailing NBSP', input: '#FFF\u00A0', code: 'INVALID_LENGTH' },
  { label: "array ['#fff']", input: ['#fff'], code: 'NOT_A_STRING' },
  { label: 'boxed String', input: new String('#fff'), code: 'NOT_A_STRING' },
  { label: 'object with toString', input: { toString: () => '#fff' }, code: 'NOT_A_STRING' },
  { label: 'Symbol', input: Symbol('hex'), code: 'NOT_A_STRING' },
  { label: 'BigInt', input: 123n, code: 'NOT_A_STRING' },
  { label: 'NaN', input: NaN, code: 'NOT_A_STRING' },
  { label: 'function', input: () => '#fff', code: 'NOT_A_STRING' },
  { label: 'true', input: true, code: 'NOT_A_STRING' },
  { label: '0', input: 0, code: 'NOT_A_STRING' },
  { label: '-0', input: -0, code: 'NOT_A_STRING' },
  { label: '1 MB string', input: 'A'.repeat(1_000_000), code: 'MISSING_HASH' },
  { label: '10 MB string', input: 'A'.repeat(10_000_000), code: 'MISSING_HASH' },
  { label: 'emoji (3 UTF-16 units)', input: '#\u{1F600}F', code: 'INVALID_CHARACTER' },
  { label: 'emoji (4 UTF-16 units)', input: '#\u{1F600}FF', code: 'INVALID_LENGTH' },
  { label: 'lone surrogate', input: '#\uD800FF', code: 'INVALID_CHARACTER' },
  { label: 'quoted "#fff"', input: '"#fff"', code: 'MISSING_HASH' },
  { label: 'surrounding spaces', input: ' #FFF ', code: 'MISSING_HASH' },
  { label: '0x prefix', input: '0xFF0000', code: 'MISSING_HASH' },
  { label: 'rgb(...)', input: 'rgb(1,2,3)', code: 'MISSING_HASH' },
  { label: '#fff;', input: '#fff;', code: 'INVALID_LENGTH' },
  { label: '#FFF,', input: '#FFF,', code: 'INVALID_LENGTH' },
  { label: '#', input: '#', code: 'INVALID_LENGTH' },
  { label: '##fff', input: '##fff', code: 'INVALID_LENGTH' },
  { label: '# fff', input: '# fff', code: 'INVALID_LENGTH' },
  { label: '#ff', input: '#ff', code: 'INVALID_LENGTH' },
  { label: '#ffff', input: '#ffff', code: 'INVALID_LENGTH' },
  { label: '#fffff', input: '#fffff', code: 'INVALID_LENGTH' },
  { label: '#fffffff', input: '#fffffff', code: 'INVALID_LENGTH' },
];

const tableRows: string[] = [];

function expectError(input: unknown): ColorErrorCode {
  const result = parseHex(input);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error(`Expected error for ${displayInput(input)}`);
  }
  return result.error.code;
}

function expectOkResult(input: string): Extract<ParseHexResult, { ok: true }> {
  const result = parseHex(input);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected ok for ${input}, got ${result.error.code}`);
  }
  return result;
}

describe('Stage 1 acceptance audit', () => {
  describe('1. hostile input', () => {
    it('never throws and returns the exact expected code for every hostile input', () => {
      const observed: Array<{ display: string; label: string; expected: string; actual: string }> =
        [];

      for (const testCase of hostileCases) {
        expect(() => parseHex(testCase.input)).not.toThrow();
        const code = expectError(testCase.input);
        expect(code).toBe(testCase.code);
        observed.push({
          display: displayInput(testCase.input),
          label: testCase.label,
          expected: testCase.code,
          actual: code,
        });
      }

      const widthLabel = Math.max('label'.length, ...observed.map((row) => row.label.length));
      const widthInput = Math.max('input'.length, ...observed.map((row) => row.display.length));
      const widthCode = Math.max('code'.length, ...observed.map((row) => row.actual.length));
      tableRows.push('HOSTILE INPUT TABLE (input -> code)');
      tableRows.push(
        `${'label'.padEnd(widthLabel)} | ${'input'.padEnd(widthInput)} | ${'code'.padEnd(widthCode)}`,
      );
      tableRows.push(
        `${'-'.repeat(widthLabel)}-+-${'-'.repeat(widthInput)}-+-${'-'.repeat(widthCode)}`,
      );
      for (const row of observed) {
        tableRows.push(
          `${row.label.padEnd(widthLabel)} | ${row.display.padEnd(widthInput)} | ${row.actual.padEnd(widthCode)}`,
        );
      }
      expect(observed).toHaveLength(hostileCases.length);
      expect(observed.every((row) => row.expected === row.actual)).toBe(true);
    });
  });

  describe('4. validation order', () => {
    it('returns the first failing check for values with several problems', () => {
      const fixtures: Array<{ input: unknown; code: ColorErrorCode }> = [
        { input: ['', '#GGGG', null], code: 'NOT_A_STRING' },
        { input: '', code: 'EMPTY_INPUT' },
        { input: 'GGGG', code: 'MISSING_HASH' },
        { input: '#GGGG', code: 'INVALID_LENGTH' },
        { input: '#GGG', code: 'INVALID_CHARACTER' },
      ];

      for (const fixture of fixtures) {
        expect(expectError(fixture.input)).toBe(fixture.code);
      }
    });
  });

  describe('5. safety', () => {
    it('keeps every error message free of more than 32 characters of the input', () => {
      const codes: ColorErrorCode[] = [
        'NOT_A_STRING',
        'EMPTY_INPUT',
        'MISSING_HASH',
        'INVALID_LENGTH',
        'INVALID_CHARACTER',
      ];
      for (const code of codes) {
        const message = COLOR_ERROR_MESSAGES[code];
        console.log(`MESSAGE ${code}: ${message} (length=${message.length})`);
        expect(message.length).toBeLessThan(128);
        expect(message.includes('#GGGG')).toBe(false);
        expect(message.includes('A'.repeat(33))).toBe(false);
      }

      // Every hostile input: no 33-character window from the input may be echoed in a message.
      for (const testCase of hostileCases) {
        const result = parseHex(testCase.input);
        if (result.ok || typeof testCase.input !== 'string' || testCase.input.length < 33) {
          continue;
        }
        const input = testCase.input;
        const windows = [
          input.slice(0, 33),
          input.slice(Math.floor(input.length / 2), Math.floor(input.length / 2) + 33),
          input.slice(input.length - 33),
        ];
        for (const window of windows) {
          expect(result.error.message.includes(window)).toBe(false);
        }
        expect(result.error.message.length).toBeLessThan(128);
      }

      const longInput = `A${'#'.repeat(10_000_000)}`;
      const longResult = parseHex(longInput);
      expect(longResult.ok).toBe(false);
      if (!longResult.ok) {
        expect(longResult.error.message).toBe(COLOR_ERROR_MESSAGES.MISSING_HASH);
        expect(longResult.error.message.length).toBeLessThan(128);
      }
    });
  });

  describe('6. purity', () => {
    it('returns fresh objects and cannot be affected by mutating a previous result', () => {
      const input = '#aBc';
      const first = expectOkResult(input);
      const second = expectOkResult(input);

      expect(first).not.toBe(second);
      expect(first.value).not.toBe(second.value);
      expect(first.value.rgb).not.toBe(second.value.rgb);

      first.value.rgb.r = 0;
      first.value.normalized = '#MUTATED';

      const third = expectOkResult(input);
      expect(third.value.rgb).toEqual({ r: 170, g: 187, b: 204 });
      expect(third.value.normalized).toBe('#AABBCC');
      expect(third.value.input).toBe(input);
      expect(second.value.rgb).toEqual({ r: 170, g: 187, b: 204 });

      expect(typeof input).toBe('string');
      expect(Object.isFrozen(input)).toBe(true);
      expect(third.value.input).toBe('#aBc');
    });

    it('fresh error objects are returned too', () => {
      const first = parseHex('#GGGG');
      const second = parseHex('#GGGG');
      expect(first).not.toBe(second);
      if (!first.ok && !second.ok) {
        expect(first.error).not.toBe(second.error);
        first.error.code = 'NOT_A_STRING';
        expect(second.error.code).toBe('INVALID_LENGTH');
        expect(expectError('#GGGG')).toBe('INVALID_LENGTH');
      } else {
        throw new Error('Expected two error results');
      }
    });
  });

  afterAll(() => {
    if (tableRows.length > 0) {
      console.log(tableRows.join('\n'));
    }
  });
});
