/**
 * Stage 5 audit item 3: validateScale contract verification.
 * Report only: never modifies src/.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage5-contract.ts
 */

import { readFileSync } from 'node:fs';

import { SHADES } from '../../src/adaptive-harmony/constants.ts';
import type { Shade } from '../../src/adaptive-harmony/constants.ts';
import { validateScale } from '../../src/adaptive-harmony/validate-scale.ts';
import type { ScaleIssue, ScaleIssueCode } from '../../src/adaptive-harmony/validate-scale.ts';
import { buildCase, mulberry32 } from './audit-stage5-lib.ts';
import type { Case } from './audit-stage5-lib.ts';

const SEED = 0xc0a7ac7;
const rng = mulberry32(SEED);

const CODE_TEMPLATES: Record<ScaleIssueCode, { severity: 'error' | 'warning'; template: string }> = {
  STRUCTURE_INVALID: {
    severity: 'error',
    template: 'Scale must be an object. | Scale must contain exactly the 11 shade keys (50..950). | Shade ${shade} must have a hex string and an oklch {l,c,h}. | Shade ${shade} hex is invalid: ${parsedHex.error.code}.',
  },
  ANCHOR_NOT_EXACT: {
    severity: 'error',
    template: 'Slot ${slot} hex must equal the normalized primary hex.',
  },
  INTENDED_LIGHTNESS_ORDER: {
    severity: 'error',
    template: 'Intended lightness must decrease from shade ${prev.shade} to ${curr.shade}.',
  },
  HEX_LIGHTNESS_ORDER: {
    severity: 'error',
    template: 'HEX-derived lightness must decrease from shade ${prev.shade} to ${curr.shade}.',
  },
  DUPLICATE_HEX: {
    severity: 'error',
    template: 'Duplicate hex ${key} (also used by shade ${existing}).',
  },
  OUT_OF_GAMUT: {
    severity: 'error',
    template: 'Intended OKLCH for shade ${entry.shade} is out of gamut.',
  },
  HEX_ROUNDTRIP_DRIFT: {
    severity: 'error',
    template: 'HEX round-trip drift for shade ${entry.shade} exceeds tolerance.',
  },
  NEUTRAL_CHROMA: {
    severity: 'error',
    template: 'Achromatic scale shade ${entry.shade} must have c < ${ACHROMATIC_EPSILON}.',
  },
  MIN_LIGHTNESS_STEP: {
    severity: 'warning',
    template: 'Lightness step between ${prev.shade} and ${curr.shade} is below minimum.',
  },
  STEP_RATIO: {
    severity: 'warning',
    template: 'Adjacent step distance ratio exceeds maximum.',
  },
  HUE_DRIFT: {
    severity: 'warning',
    template: 'Hue drift for shade ${entry.shade} exceeds maximum.',
  },
};

function cloneScale(c: Case): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const shade of SHADES) {
    const e = c.scale[shade];
    out[String(shade)] = { hex: e.hex, oklch: { ...e.oklch } };
  }
  return out;
}

function entry(s: Record<string, unknown>, shade: Shade): { hex: string; oklch: { l: number; c: number; h: number } } {
  return s[String(shade)] as { hex: string; oklch: { l: number; c: number; h: number } };
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, out, depth + 1);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out.push(k);
      collectStrings(v, out, depth + 1);
    }
  }
}

const source = readFileSync('src/adaptive-harmony/validate-scale.ts', 'utf8');
const declaredCodes = [
  ...new Set([...source.matchAll(/\| '([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1] as ScaleIssueCode)),
].sort();
const templateCodes = Object.keys(CODE_TEMPLATES).sort() as ScaleIssueCode[];

console.log('=== Stage 5 audit item 3: CONTRACT ===');
console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED})`);
console.log(`Declared codes (ScaleIssueCode union): ${declaredCodes.join(', ')}`);
console.log(`Template table codes: ${templateCodes.join(', ')}`);
console.log(`Declared === template table: ${JSON.stringify(declaredCodes) === JSON.stringify(templateCodes)}`);

const sampleIssues = new Map<ScaleIssueCode, { issue: ScaleIssue; primary: string; slot: Shade }>();
let checked = 0;
let okMismatch = 0;
let nondeterministic = 0;
let badCode = 0;
let longEcho = 0;
let longEchoExample = '';
const samplesByCode = new Map<ScaleIssueCode, number>();

const pool: Case[] = [];
for (let i = 0; i < 300; i += 1) {
  const r = Math.floor(rng() * 256);
  const g = Math.floor(rng() * 256);
  const b = Math.floor(rng() * 256);
  const c = buildCase(`#${r.toString(16).padStart(2, '0').toUpperCase()}${g.toString(16).padStart(2, '0').toUpperCase()}${b.toString(16).padStart(2, '0').toUpperCase()}`);
  if (c) pool.push(c);
}
const fixture = buildCase('#6750A4') as Case;
pool.push(fixture);

const LONG_MARKER = 'Z'.repeat(120);
const testInputs: Array<{ label: string; primary: string; args: unknown[] }> = [];
for (let i = 0; i < 600; i += 1) {
  const c = pool[Math.floor(rng() * pool.length)] as Case;
  const s = cloneScale(c);
  const shade = SHADES[Math.floor(rng() * SHADES.length)] as Shade;
  const mode = i % 12;
  if (mode === 0) delete s[String(shade)];
  else if (mode === 1) s[LONG_MARKER] = { hex: LONG_MARKER, text: LONG_MARKER };
  else if (mode === 2) entry(s, shade).hex = '#ZZZZZZ';
  else if (mode === 3) (entry(s, shade) as unknown as Record<string, unknown>)['hex'] = 123;
  else if (mode === 4) entry(s, shade).oklch.l = Number.NaN;
  else if (mode === 5) {
    const a = SHADES[2] as Shade;
    const b = SHADES[3] as Shade;
    const tmp = s[String(a)];
    s[String(a)] = s[String(b)];
    s[String(b)] = tmp;
  } else if (mode === 6) entry(s, SHADES[4] as Shade).hex = entry(s, shade).hex.toLowerCase();
  else if (mode === 7) entry(s, c.slot).hex = entry(s, c.slot).hex.toLowerCase();
  else if (mode === 8) entry(s, shade).oklch = { ...entry(s, shade).oklch, c: 0.9 };
  else if (mode === 9) entry(s, shade).oklch = { ...entry(s, shade).oklch, h: 0 };
  else if (mode === 10) {
    entry(s, shade).hex = LONG_MARKER;
    s[LONG_MARKER] = LONG_MARKER;
  } else {
    // Valid scale.
  }
  testInputs.push({
    label: `case#${i} primary=${c.hex} slot=${c.slot} mode=${mode}`,
    primary: c.hex,
    args: [
      s,
      mode === 11 ? c.parsed : { ...c.parsed, normalized: c.parsed.normalized },
      c.analysis,
      c.slot,
    ],
  });
}

// Explicit long-string marker cases for echo verification.
{
  const c = fixture;
  const s = cloneScale(c);
  (s as Record<string, unknown>)[LONG_MARKER] = LONG_MARKER;
  testInputs.push({ label: 'long-marker extra key', primary: c.hex, args: [s, c.parsed, c.analysis, c.slot] });
  const s2 = cloneScale(c);
  (entry(s2, 50) as unknown as Record<string, unknown>)['hex'] = LONG_MARKER;
  testInputs.push({ label: 'long-marker hex', primary: c.hex, args: [s2, c.parsed, c.analysis, c.slot] });
}

// Ensure every code has a sample, including NEUTRAL_CHROMA (achromatic primary + tinted shade).
{
  const gray = buildCase('#808080') as Case;
  const s = cloneScale(gray);
  const shade = 400 as Shade;
  s[String(shade)] = {
    hex: '#8A7585',
    oklch: { ...entry(s, shade).oklch, c: 0.05 },
  };
  testInputs.push({ label: 'achromatic primary with tinted shade', primary: gray.hex, args: [s, gray.parsed, gray.analysis, gray.slot] });
}

const CODE_RE = /^[A-Z][A-Z0-9_]*$/;

for (const test of testInputs) {
  const r1 = validateScale(test.args[0], test.args[1] as never, test.args[2] as never, test.args[3] as never);
  const r2 = validateScale(test.args[0], test.args[1] as never, test.args[2] as never, test.args[3] as never);
  checked += 1;
  if (r1.ok !== (r1.errors.length === 0)) okMismatch += 1;
  if (JSON.stringify(r1) !== JSON.stringify(r2)) nondeterministic += 1;

  const strings: string[] = [];
  collectStrings(test.args, strings);
  const allIssues: ScaleIssue[] = [...r1.errors, ...r1.warnings];
  for (const issue of allIssues) {
    if (!CODE_RE.test(issue.code) || !templateCodes.includes(issue.code)) badCode += 1;
    samplesByCode.set(issue.code, (samplesByCode.get(issue.code) ?? 0) + 1);
    const sample = sampleIssues.get(issue.code);
    if (!sample) sampleIssues.set(issue.code, { issue, primary: test.primary, slot: test.args[3] as Shade });
    for (const inputString of strings) {
      if (inputString.length <= 32) continue;
      for (let start = 0; start <= inputString.length - 33; start += 1) {
        const slice = inputString.slice(start, start + 33);
        if (issue.message.includes(slice)) {
          longEcho += 1;
          if (!longEchoExample) longEchoExample = `${test.label} code=${issue.code} msg="${issue.message}"`;
          break;
        }
      }
    }
  }
}

console.log('\n=== Issue code catalog (code | severity | message template | sample issue) ===');
for (const code of templateCodes) {
  const meta = CODE_TEMPLATES[code];
  const sample = sampleIssues.get(code);
  console.log(`  ${code}`);
  console.log(`    severity: ${meta.severity}`);
  console.log(`    template: ${meta.template}`);
  console.log(
    `    sample:   ${sample ? `${sample.issue.code} (primary=${sample.primary}, slot=${sample.slot}, shade=${sample.issue.shade ?? 'no-shade'}, value=${sample.issue.value ?? 'n/a'}) "${sample.issue.message}"` : '<no sample generated>'}`,
  );
  console.log(`    observed in ${samplesByCode.get(code) ?? 0} of ${checked} cases`);
}

// Verify severity matches catalog (errors only error-severity codes, warnings only warning codes).
let severityMismatch = 0;
for (const test of testInputs) {
  const r = validateScale(test.args[0], test.args[1] as never, test.args[2] as never, test.args[3] as never);
  for (const issue of r.errors) if (CODE_TEMPLATES[issue.code].severity !== 'error') severityMismatch += 1;
  for (const issue of r.warnings) if (CODE_TEMPLATES[issue.code].severity !== 'warning') severityMismatch += 1;
}

console.log('\n=== Contract checks ===');
console.log(`Cases checked: ${checked}`);
console.log(`ok === (errors.length === 0) mismatches: ${okMismatch}`);
console.log(`Deterministic issue order mismatches: ${nondeterministic}`);
console.log(`Severity mismatches (error/warning bucket): ${severityMismatch}`);
console.log(`Invalid/unstable codes: ${badCode}`);
console.log(`Messages echoing >32 characters of any input string: ${longEcho}${longEchoExample ? ` (e.g. ${longEchoExample})` : ''}`);
console.log(`All 11 codes produced samples: ${sampleIssues.size === templateCodes.length}`);
