/**
 * Stage 6 audit: browser bundle with esbuild (platform=browser), no Node
 * builtins, minified and gzip sizes.
 *
 * Run: pnpm exec tsx scripts/audit/audit-stage6-bundle.ts
 */

import { spawnSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const REPO = process.cwd();
const OUT_NAME = 'browser.min.js';
const REPORT = resolve(REPO, 'scripts/audit/audit-stage6-bundle-report.txt');

const temp = mkdtempSync(join(tmpdir(), 'dre-browser-bundle-'));
try {
  const outfile = join(temp, OUT_NAME);
  const cli = resolve(REPO, 'node_modules/.bin/esbuild.cmd');
  const args = [
    'src/index.ts',
    '--bundle',
    '--minify',
    '--platform=browser',
    '--format=esm',
    `--outfile=${outfile}`,
  ];
  const command = process.platform === 'win32' ? cli : resolve(REPO, 'node_modules/.bin/esbuild');
  const run = spawnSync(command, args, {
    cwd: REPO,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  if (run.error) throw run.error;
  if (run.status !== 0) {
    throw new Error(`esbuild failed (status ${run.status}): ${output}`);
  }

  const code = readFileSync(outfile, 'utf8');
  const minBytes = Buffer.byteLength(code, 'utf8');
  const gzipBytes = gzipSync(code, { level: 9 }).length;

  const builtins = new Set([
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
  ]);
  const specifiers: string[] = [];
  for (const match of code.matchAll(/(?:\bfrom\s*|\bimport\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)["']([^"']+)["']/gu)) {
    specifiers.push(match[1] as string);
  }
  const hits = [
    ...specifiers.filter((specifier) => builtins.has(specifier)),
    ...[...code.matchAll(/\b(?:process|Buffer|__dirname|__filename)\b/gu)].map((m) => m[0]),
  ];

  const lines = [
    '=== Stage 6 audit: esbuild browser bundle ===',
    'Command: esbuild src/index.ts --bundle --minify --platform=browser --format=esm --outfile=<temp>/browser.min.js',
    `esbuild status: ${run.status}`,
    `${output.trim()}`,
    `minified size: ${minBytes.toLocaleString('en-US')} bytes (${(minBytes / 1024).toFixed(2)} KiB)`,
    `gzip size: ${gzipBytes.toLocaleString('en-US')} bytes (${(gzipBytes / 1024).toFixed(2)} KiB)`,
    `Node builtin / platform-global hits: ${hits.length}${hits.length > 0 ? ` (${hits.join(', ')})` : ''}`,
    '',
  ];
  const report = lines.join('\n');
  writeFileSync(REPORT, report, 'utf8');
  console.log(report.trim());
  if (hits.length > 0) {
    process.exitCode = 1;
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
