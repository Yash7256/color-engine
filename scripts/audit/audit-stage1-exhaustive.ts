import { COLOR_ERROR_MESSAGES, type ColorErrorCode } from '../../src/core/color-errors.ts';
import { parseHex } from '../../src/core/color-parser.ts';

const ALL_CODES: ColorErrorCode[] = [
  'NOT_A_STRING',
  'EMPTY_INPUT',
  'MISSING_HASH',
  'INVALID_LENGTH',
  'INVALID_CHARACTER',
];

const HEX_DIGITS = '0123456789abcdef';
const twoDigitHexLower: string[] = [];
const twoDigitHexUpper: string[] = [];
for (let value = 0; value < 256; value += 1) {
  twoDigitHexLower.push(value.toString(16).padStart(2, '0'));
  twoDigitHexUpper.push(value.toString(16).toUpperCase().padStart(2, '0'));
}

interface Mismatch {
  section: string;
  input: string;
  field: string;
  expected: string;
  actual: string;
}

const mismatches: Mismatch[] = [];
const MAX_REPORTED_MISMATCHES = 20;

function recordMismatch(section: string, input: string, field: string, expected: unknown, actual: unknown): void {
  if (mismatches.length < MAX_REPORTED_MISMATCHES) {
    mismatches.push({
      section,
      input: input.length > 60 ? `${input.slice(0, 40)}â€¦[len=${input.length}]` : input,
      field,
      expected: String(expected),
      actual: String(actual),
    });
  }
}

function expectSuccess(section: string, input: string): { normalized: string; r: number; g: number; b: number } | null {
  const result = parseHex(input);
  if (!result.ok) {
    recordMismatch(section, input, 'ok', 'true', `false (${result.error.code})`);
    return null;
  }
  return {
    normalized: result.value.normalized,
    r: result.value.rgb.r,
    g: result.value.rgb.g,
    b: result.value.rgb.b,
  };
}

function checkColor(
  section: string,
  input: string,
  expectedNormalized: string,
  expectedR: number,
  expectedG: number,
  expectedB: number,
): void {
  const actual = expectSuccess(section, input);
  if (actual === null) {
    return;
  }
  if (actual.normalized !== expectedNormalized) {
    recordMismatch(section, input, 'normalized', expectedNormalized, actual.normalized);
  }
  if (actual.r !== expectedR) {
    recordMismatch(section, input, 'rgb.r', expectedR, actual.r);
  }
  if (actual.g !== expectedG) {
    recordMismatch(section, input, 'rgb.g', expectedG, actual.g);
  }
  if (actual.b !== expectedB) {
    recordMismatch(section, input, 'rgb.b', expectedB, actual.b);
  }
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

function main(): void {
  console.log('=== Stage 1 exhaustive correctness audit ===\n');

  console.log('Error messages by code:');
  for (const code of ALL_CODES) {
    console.log(`  ${code}: ${COLOR_ERROR_MESSAGES[code]} (length=${COLOR_ERROR_MESSAGES[code].length})`);
  }
  console.log('');

  // 2. Exhaustive six-digit sweep.
  const exhaustiveStart = performance.now();
  for (let r = 0; r < 256; r += 1) {
    for (let g = 0; g < 256; g += 1) {
      for (let b = 0; b < 256; b += 1) {
        const input = `#${twoDigitHexLower[r]}${twoDigitHexLower[g]}${twoDigitHexLower[b]}`;
        const expected = `#${twoDigitHexUpper[r]}${twoDigitHexUpper[g]}${twoDigitHexUpper[b]}`;
        checkColor('six-digit', input, expected, r, g, b);
      }
    }
  }
  const exhaustiveMs = performance.now() - exhaustiveStart;
  console.log(`Six-digit sweep: 16777216 values in ${exhaustiveMs.toFixed(1)} ms`);
  console.log(`  mismatches so far: ${mismatches.length}\n`);

  // Upper / lower / mixed case variants for a sampled subset (every 17th channel value).
  const sampledValues: number[] = [];
  for (let v = 0; v <= 255; v += 17) {
    sampledValues.push(v);
  }
  let variantCount = 0;
  for (const r of sampledValues) {
    for (const g of sampledValues) {
      for (const b of sampledValues) {
        const channels = [r, g, b];
        const variants = [
          `#${twoDigitHexUpper[r]}${twoDigitHexUpper[g]}${twoDigitHexUpper[b]}`,
          `#${twoDigitHexLower[r]}${twoDigitHexLower[g]}${twoDigitHexLower[b]}`,
          `#${twoDigitHexLower[r]}${twoDigitHexUpper[g]}${twoDigitHexLower[b]}`,
          `#${twoDigitHexUpper[r]}${twoDigitHexLower[g]}${twoDigitHexUpper[b]}`,
        ];
        const expected = `#${twoDigitHexUpper[r]}${twoDigitHexUpper[g]}${twoDigitHexUpper[b]}`;
        for (const input of variants) {
          checkColor('case-variant', input, expected, channels[0], channels[1], channels[2]);
          variantCount += 1;
        }
      }
    }
  }
  console.log(`Case variants: ${variantCount} values (upper/lower/mixed, sampled subset)`);
  console.log(`  mismatches so far: ${mismatches.length}\n`);

  // All 4096 three-digit values, checked against independent nibble expansion.
  let shortCount = 0;
  for (const a of HEX_DIGITS) {
    for (const b of HEX_DIGITS) {
      for (const c of HEX_DIGITS) {
        const input = `#${a}${b}${c}`;
        const expected = `#${a.toUpperCase()}${a.toUpperCase()}${b.toUpperCase()}${b.toUpperCase()}${c.toUpperCase()}${c.toUpperCase()}`;
        checkColor(
          'three-digit',
          input,
          expected,
          Number.parseInt(`${a}${a}`, 16),
          Number.parseInt(`${b}${b}`, 16),
          Number.parseInt(`${c}${c}`, 16),
        );
        shortCount += 1;
      }
    }
  }
  console.log(`Three-digit sweep: ${shortCount} values`);
  console.log(`  mismatches so far: ${mismatches.length}\n`);

  // 3. Seeded totality fuzz: 1M mixed random inputs.
  const SEED = 0x5eed1234;
  console.log(`Fuzz seed: ${SEED} (0x${SEED.toString(16)})`);
  const random = mulberry32(SEED);
  const hexChars = '0123456789abcdefABCDEF';
  const nonHexChars = 'ghijklmnopqrstuvwxyzGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()[]{}<>?/\\|;:,. "\'`~+-=_#';
  const unicodeChars = '\uFF03\u0410\u0661\u200B\uFEFF\u00A0\uD800\uDC00\u{1F600}\u0000\n\r\t';
  const pool = `${hexChars}${nonHexChars}${unicodeChars}`;
  const nonStringInputs: unknown[] = [
    null,
    undefined,
    0,
    -0,
    NaN,
    Infinity,
    true,
    false,
    123n,
    Symbol('fuzz'),
    {},
    [],
    ['#fff'],
    new String('#fff'),
    () => '#fff',
    new Date(),
    Object.create(null),
  ];
  const outcomeCounts = new Map<string, number>();
  let fuzzThrows = 0;
  let fuzzInvalidCode = 0;
  let fuzzOk = 0;
  const fuzzStart = performance.now();
  for (let iteration = 0; iteration < 1_000_000; iteration += 1) {
    let input: unknown;
    if (random() < 0.85) {
      const length = Math.floor(random() * 13);
      let value = '';
      for (let index = 0; index < length; index += 1) {
        value += pick(pool, random);
      }
      input = value;
    } else {
      input = pick(nonStringInputs, random);
    }

    let result: ReturnType<typeof parseHex>;
    try {
      result = parseHex(input);
    } catch {
      fuzzThrows += 1;
      continue;
    }
    if (result.ok) {
      fuzzOk += 1;
      outcomeCounts.set('OK', (outcomeCounts.get('OK') ?? 0) + 1);
    } else if (ALL_CODES.includes(result.error.code)) {
      outcomeCounts.set(result.error.code, (outcomeCounts.get(result.error.code) ?? 0) + 1);
    } else {
      fuzzInvalidCode += 1;
      outcomeCounts.set(`UNKNOWN:${String(result.error.code)}`, 1);
    }
  }
  const fuzzMs = performance.now() - fuzzStart;
  console.log(`Fuzz: 1000000 inputs in ${fuzzMs.toFixed(1)} ms`);
  console.log(`  throws: ${fuzzThrows}, unknown codes: ${fuzzInvalidCode}, ok: ${fuzzOk}`);
  console.log(`  outcomes: ${[...outcomeCounts].sort().map(([code, count]) => `${code}=${count}`).join(' ')}\n`);

  // 5. Safety: large strings must be rejected by the length check alone.
  function timeParse(input: string): { ms: number; code: string } {
    const start = performance.now();
    const result = parseHex(input);
    const ms = performance.now() - start;
    const code = result.ok ? 'OK' : result.error.code;
    return { ms, code };
  }
  const oneMb = 'A'.repeat(1_000_000);
  const tenMb = 'A'.repeat(10_000_000);
  const oneMbResult = timeParse(oneMb);
  const tenMbResult = timeParse(tenMb);
  console.log('Safety timings (parse only, string already allocated):');
  console.log(`  1 MB:  ${oneMbResult.ms.toFixed(4)} ms -> ${oneMbResult.code}`);
  console.log(`  10 MB: ${tenMbResult.ms.toFixed(4)} ms -> ${tenMbResult.code}\n`);

  // 7. Performance: 1M valid parses.
  const perfStart = performance.now();
  let perfOk = 0;
  for (let iteration = 0; iteration < 1_000_000; iteration += 1) {
    if (parseHex('#6750A4').ok) {
      perfOk += 1;
    }
  }
  const perfMs = performance.now() - perfStart;
  console.log(
    `Performance: ${perfOk} valid parses in ${perfMs.toFixed(1)} ms ` +
      `(${(1_000_000 / (perfMs / 1000)).toFixed(0)} ops/sec)\n`,
  );

  // Overall result.
  console.log('=== MISMATCH REPORT ===');
  if (mismatches.length === 0) {
    console.log('0 mismatches across all exhaustive and case-variant checks.');
  } else {
    console.log(`${mismatches.length} mismatches (first ${MAX_REPORTED_MISMATCHES} shown):`);
    for (const mismatch of mismatches) {
      console.log(
        `  ${mismatch.section} ${mismatch.input} ${mismatch.field}: ` +
          `expected ${mismatch.expected}, got ${mismatch.actual}`,
      );
    }
  }
  const safetyOk = oneMbResult.ms < 50 && tenMbResult.ms < 50;
  console.log(`\nSafety fast-path: ${safetyOk ? 'PASS' : 'FAIL'}`);
  console.log(
    `Fuzz totality: ${fuzzThrows === 0 && fuzzInvalidCode === 0 ? 'PASS' : 'FAIL'}`,
  );
}

main();
