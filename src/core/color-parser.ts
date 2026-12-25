import type { ColorError, ColorErrorCode } from './color-errors';
import { COLOR_ERROR_MESSAGES } from './color-errors';
import type { ParsedHex, Result } from './color-types';

const SHORT_DIGITS = 3;
const LONG_DIGITS = 6;

export type ParseHexResult = Result<ParsedHex, ColorError>;

function failure(code: ColorErrorCode): ParseHexResult {
  return { ok: false, error: { code, message: COLOR_ERROR_MESSAGES[code] } };
}

function expandShort(digits: string): string {
  return digits
    .split('')
    .map((digit) => digit + digit)
    .join('');
}

/**
 * Parse `#RGB` or `#RRGGBB` without coercing, trimming, or throwing.
 *
 * @example Accepted inputs
 * ```ts
 * parseHex('#6750a4');
 * // { ok: true, value: { input: '#6750a4', normalized: '#6750A4',
 * //                      rgb: { r: 103, g: 80, b: 164 } } }
 *
 * parseHex('#f60');
 * // { ok: true, value: { input: '#f60', normalized: '#FF6600',
 * //                      rgb: { r: 255, g: 102, b: 0 } } }
 * ```
 *
 * @example Rejected inputs
 * ```ts
 * parseHex('6750A4');   // { ok: false, error: { code: 'MISSING_HASH', ... } }
 * parseHex('#GG50A4');  // { ok: false, error: { code: 'INVALID_CHARACTER', ... } }
 * parseHex(' #6750A4'); // { ok: false, error: { code: 'MISSING_HASH', ... } }
 * ```
 */
export function parseHex(input: unknown): ParseHexResult {
  if (typeof input !== 'string') {
    return failure('NOT_A_STRING');
  }
  if (input.length === 0) {
    return failure('EMPTY_INPUT');
  }
  if (input.charAt(0) !== '#') {
    return failure('MISSING_HASH');
  }

  const digits = input.slice(1);
  if (digits.length !== SHORT_DIGITS && digits.length !== LONG_DIGITS) {
    return failure('INVALID_LENGTH');
  }
  // Keep the regex in the call path (not a module-level constant) so its
  // behavior is exercised by every parse, including mutation testing.
  if (!/^[0-9a-fA-F]+$/u.test(digits)) {
    return failure('INVALID_CHARACTER');
  }

  const expanded = digits.length === SHORT_DIGITS ? expandShort(digits) : digits;
  const normalized = `#${expanded.toUpperCase()}`;

  return {
    ok: true,
    value: {
      input,
      normalized,
      rgb: {
        r: Number.parseInt(expanded.slice(0, 2), 16),
        g: Number.parseInt(expanded.slice(2, 4), 16),
        b: Number.parseInt(expanded.slice(4, 6), 16),
      },
    },
  };
}
