export type ColorErrorCode =
  /** The input is not a primitive string. */
  | 'NOT_A_STRING'
  /** The input is an empty string. */
  | 'EMPTY_INPUT'
  /** The input does not begin with `#`. */
  | 'MISSING_HASH'
  /** The input has fewer or more than 3 or 6 digits after `#`. */
  | 'INVALID_LENGTH'
  /** The digits after `#` contain a character outside 0-9, a-f and A-F. */
  | 'INVALID_CHARACTER';

export interface ColorError {
  code: ColorErrorCode;
  message: string;
}

export const COLOR_ERROR_MESSAGES: Readonly<Record<ColorErrorCode, string>> = {
  NOT_A_STRING: 'Hex color must be a string.',
  EMPTY_INPUT: 'Hex color must not be empty.',
  MISSING_HASH: "Hex color must start with '#'.",
  INVALID_LENGTH: "Hex color must have 3 or 6 digits after '#'.",
  INVALID_CHARACTER: 'Hex color must contain only hexadecimal digits (0-9, a-f, A-F).',
};
