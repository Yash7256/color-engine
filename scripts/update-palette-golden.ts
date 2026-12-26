/**
 * Regenerate `tests/regression/palette-golden.json` from the current public API.
 *
 * Run after any intentional palette change (and bump PALETTE_VERSION first):
 *   pnpm exec tsx scripts/update-palette-golden.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { format } from 'prettier';
import { PALETTE_CONSTANTS } from '../src/palette/constants';
import { generateAdaptivePalette } from '../src/palette/index';
import { hexByte, mulberry32 } from './audit/audit-stage5-lib';

const OUTPUT = resolve(import.meta.dirname, '../tests/regression/palette-golden.json');

const FIXTURES: string[] = [
  // 22 Tailwind 500 colours
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#EAB308',
  '#84CC16',
  '#22C55E',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#D946EF',
  '#EC4899',
  '#F43F5E',
  '#64748B',
  '#6B7280',
  '#71717A',
  '#737373',
  '#78716C',
  // Brands
  '#6750A4',
  '#635BFF',
  '#1DB954',
  '#1877F2',
  '#4285F4',
  '#E50914',
  '#FF9900',
  '#4A154B',
  // Tinted grays
  '#7D8C82',
  '#F0F7F2',
  '#0E1310',
  '#010102',
  '#FEFFFF',
  // Grays
  '#808080',
  '#F5F5F5',
  '#1A1A1A',
  // Extremes
  '#FFFFFF',
  '#000000',
  '#FFFF00',
  '#0000FF',
  '#00FF00',
  '#FF0000',
];

const rng = mulberry32(0xc0ffee);
for (let i = 0; i < 56; i += 1) {
  const r = Math.floor(rng() * 256);
  const g = Math.floor(rng() * 256);
  const b = Math.floor(rng() * 256);
  FIXTURES.push(`#${hexByte(r)}${hexByte(g)}${hexByte(b)}`);
}

const fixtures = FIXTURES.map((input) => ({
  input,
  result: generateAdaptivePalette({ primary: input }),
}));

const payload = {
  paletteVersion: PALETTE_CONSTANTS.PALETTE_VERSION,
  fixtureCount: fixtures.length,
  fixtures,
};

mkdirSync(dirname(OUTPUT), { recursive: true });
// Format with Prettier so the regenerated file passes `pnpm format:check`.
const formatted = await format(`${JSON.stringify(payload, null, 2)}\n`, { parser: 'json' });
writeFileSync(OUTPUT, formatted, 'utf8');
console.log(
  `Updated ${OUTPUT}: ${fixtures.length} fixtures for PALETTE_VERSION=${PALETTE_CONSTANTS.PALETTE_VERSION}.`,
);
