/**
 * Stage 5 audit items 7 (coverage/portability) and 8 (threshold inventory).
 * Report only: never modifies src/.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-inventory.ts
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  ENDPOINT_TOLERANCE,
  HEX_ROUNDTRIP_TOLERANCE,
  HUE_CHECK_MIN_CHROMA,
  HUE_DRIFT_MAX,
  INTENDED_HUE_TOLERANCE,
  MIN_LIGHTNESS_STEP,
  MIN_LIGHTNESS_STEP_ERROR,
  POSITION_EPSILON,
  STEP_RATIO_MAX,
} from '../../src/adaptive-harmony/constants.ts';
import { ACHROMATIC_EPSILON, GAMUT_EPSILON } from '../../src/core/color-math.ts';

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) walk(path, out);
    else if (name.name.endsWith('.ts')) out.push(path);
  }
  return out;
}

console.log('=== Stage 5 audit item 8: THRESHOLD INVENTORY ===');
const CONSTANTS = [
  { name: 'HEX_ROUNDTRIP_TOLERANCE', value: HEX_ROUNDTRIP_TOLERANCE, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'MIN_LIGHTNESS_STEP', value: MIN_LIGHTNESS_STEP, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'MIN_LIGHTNESS_STEP_ERROR', value: MIN_LIGHTNESS_STEP_ERROR, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'STEP_RATIO_MAX', value: STEP_RATIO_MAX, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'HUE_DRIFT_MAX', value: HUE_DRIFT_MAX, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'HUE_CHECK_MIN_CHROMA', value: HUE_CHECK_MIN_CHROMA, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'INTENDED_HUE_TOLERANCE', value: INTENDED_HUE_TOLERANCE, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'ENDPOINT_TOLERANCE', value: ENDPOINT_TOLERANCE, definedIn: 'src/adaptive-harmony/constants.ts' },
  { name: 'GAMUT_EPSILON', value: GAMUT_EPSILON, definedIn: 'src/core/color-math.ts' },
  { name: 'ACHROMATIC_EPSILON', value: ACHROMATIC_EPSILON, definedIn: 'src/core/color-math.ts' },
  { name: 'POSITION_EPSILON', value: POSITION_EPSILON, definedIn: 'src/adaptive-harmony/constants.ts' },
];
for (const c of CONSTANTS) {
  console.log(`  ${c.name.padEnd(26)} = ${String(c.value).padEnd(10)} (${c.definedIn})`);
}

const srcFiles = walk('src').sort();
const validateSource = readFileSync('src/adaptive-harmony/validate-scale.ts', 'utf8');
const constantsSource = readFileSync('src/adaptive-harmony/constants.ts', 'utf8');

console.log('\n=== Usage in validate-scale.ts ===');
for (const c of CONSTANTS) {
  const uses = [...validateSource.matchAll(new RegExp(`\\b${c.name}\\b`, 'g'))].length;
  console.log(`  ${c.name.padEnd(26)} referenced ${uses}x`);
}

console.log('\n=== Duplicate definitions in src/ ===');
for (const c of CONSTANTS) {
  const defs = srcFiles.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((line, i) => ({ line, no: i + 1 }))
      .filter(({ line }) => new RegExp(`(?:const|let|var)\\s+${c.name}\\b`).test(line))
      .map(({ no }) => `${file}:${no}`),
  );
  console.log(`  ${c.name.padEnd(26)} definitions=${defs.length} [${defs.join(', ')}]`);
}

console.log('\n=== Hard-coded numeric literals matching validation constants in src/ ===');
const LITERAL_PATTERNS: Record<string, string> = {
  HEX_ROUNDTRIP_TOLERANCE: '0.005',
  MIN_LIGHTNESS_STEP: '0.02',
  MIN_LIGHTNESS_STEP_ERROR: '0.008',
  STEP_RATIO_MAX: '4',
  HUE_DRIFT_MAX: '5',
  HUE_CHECK_MIN_CHROMA: '0.02',
  INTENDED_HUE_TOLERANCE: '1e-6',
  ENDPOINT_TOLERANCE: '0.01',
  GAMUT_EPSILON: '1e-6',
  ACHROMATIC_EPSILON: '1e-6',
  POSITION_EPSILON: '1e-9',
};
for (const [name, literal] of Object.entries(LITERAL_PATTERNS)) {
  const escaped = literal.replaceAll('.', '\\.');
  const hits = srcFiles.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((line, i) => ({ line, no: i + 1 }))
      .filter(({ line }) => {
        const stripped = line.replace(/\/\/.*$/, '');
        return new RegExp(`(?<![\\w.])${escaped}(?![\\w.])`, 'g').test(stripped);
      })
      .map(({ line, no }) => `${file}:${no}: ${line.trim()}`),
  );
  console.log(`  ${name.padEnd(26)} literal ${literal} in ${hits.length} lines:`);
  for (const hit of hits.slice(0, 30)) console.log(`    ${hit}`);
  if (hits.length > 30) console.log(`    ... (+${hits.length - 30} more)`);
}

console.log('\n=== Forbidden Node/platform globals in validate-scale.ts and constants.ts ===');
const FORBIDDEN = ['fs', 'process', 'Buffer', 'require', 'Date', 'Math.random'];
for (const [label, source] of [['src/adaptive-harmony/validate-scale.ts', validateSource], ['src/adaptive-harmony/constants.ts', constantsSource]] as const) {
  const lines = source.split(/\r?\n/);
  const hits: string[] = [];
  for (const token of FORBIDDEN) {
    const regex = token === 'Math.random'
      ? /Math\.random/g
      : new RegExp(`\\b${token}\\b`, 'g');
    for (let i = 0; i < lines.length; i += 1) {
      if (regex.test(lines[i] as string)) {
        hits.push(`${label}:${i + 1}: ${token}: ${(lines[i] as string).trim()}`);
      }
      regex.lastIndex = 0;
    }
  }
  console.log(`  ${label}: ${hits.length} matches`);
  for (const hit of hits) console.log(`    ${hit}`);
}

console.log('\n=== Stage 5 audit item 7: coverage (default vitest config + json-summary for per-file numbers) ===');
let coverageOutput: string;
try {
  coverageOutput = execFileSync(
    'pnpm',
    ['exec', 'vitest', 'run', '--coverage', '--coverage.reporter=json-summary'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 },
  );
} catch (error) {
  const e = error as { stdout?: string; stderr?: string };
  coverageOutput = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
}
console.log(coverageOutput.split(/\r?\n/).filter((line) =>
  /No files with missing|fully covered|Test Files|Tests |Statements|Branches|Functions|Lines |ERROR|failed/i.test(line),
).join('\n'));
try {
  const summary = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8')) as Record<string, Record<string, { total: number; covered: number; pct: number }>>;
  for (const [path, metrics] of Object.entries(summary)) {
    if (!path.endsWith('validate-scale.ts')) continue;
    console.log(`validate-scale.ts (${path}):`);
    for (const metric of ['statements', 'branches', 'functions', 'lines']) {
      const m = metrics[metric];
      if (m) console.log(`  ${metric.padEnd(11)}: ${m.pct}% (${m.covered}/${m.total})`);
    }
  }
} catch (error) {
  console.log(`Could not read coverage/coverage-summary.json: ${String(error)}`);
}
