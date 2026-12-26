import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = process.cwd();
const failures: string[] = [];

function run(command: string, args: string[], cwd: string, label: string): boolean {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32' && (command === 'pnpm' || command === 'npm'),
    env: process.env,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (output.trim().length > 0) {
    console.log(`--- ${label} ---\n${output.trim()}`);
  }
  if (result.error) {
    failures.push(`${label}: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    failures.push(`${label}: exited with ${result.status}`);
    return false;
  }
  return true;
}

function main(): void {
  const temp = mkdtempSync(join(tmpdir(), 'adaptive-harmony-package-consumer-'));
  console.log(`Temp consumer project (outside repo): ${temp}`);
  try {
    if (!run('pnpm', ['build'], REPO, 'build')) {
      return;
    }

    if (!run('pnpm', ['pack', '--pack-destination', temp], REPO, 'pnpm pack')) {
      return;
    }
    const tarball = readdirSync(temp).find((file) => file.endsWith('.tgz'));
    if (tarball === undefined) {
      failures.push('pnpm pack: no .tgz file produced');
      return;
    }
    const tarballPath = join(temp, tarball);
    console.log(`Tarball: ${tarballPath}`);

    writeFileSync(
      join(temp, 'package.json'),
      `${JSON.stringify({ name: 'adaptive-harmony-package-consumer', version: '1.0.0', private: true, type: 'module' }, null, 2)}\n`,
    );
    // Offline install: the packed tarball has zero runtime dependencies, so
    // nothing is fetched from the network.
    if (
      !run(
        'npm',
        ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarballPath],
        temp,
        'install tarball (offline)',
      )
    ) {
      return;
    }
    // TypeScript comes from the repo's own installed devDependencies — no
    // network install of typescript into the scratch consumer.
    const repoTsc = join(REPO, 'node_modules', 'typescript', 'bin', 'tsc');

    writeFileSync(
      join(temp, 'esm-consumer.mjs'),
      [
        "import assert from 'node:assert/strict';",
        "import { ALGORITHM_VERSION, ColorEngineError, SHADES, generateAdaptiveHarmony, generateAdaptivePalette, parseHex, tryGenerateAdaptiveHarmony } from 'adaptive-harmony';",
        "import { generateAdaptivePalette as generateAdaptivePaletteFromSubpath } from 'adaptive-harmony/palette';",
        'assert.equal(generateAdaptivePalette, generateAdaptivePaletteFromSubpath);',
        "const result = generateAdaptiveHarmony({ primary: '#6750A4' });",
        "assert.equal(result.mode, 'adaptive-harmony');",
        'assert.equal(result.metadata.algorithmVersion, ALGORITHM_VERSION);',
        'assert.equal(result.primary.assignedShade, 700);',
        'assert.equal(result.shades[700], "#6750A4");',
        'assert.equal(result.shades[50], "#F5F3FF");',
        'assert.equal(SHADES.length, 11);',
        'let code = null;',
        'try { generateAdaptiveHarmony({ primary: "6750A4" }); } catch (error) {',
        '  assert.ok(error instanceof ColorEngineError);',
        '  code = error.parseCode;',
        '}',
        'assert.equal(code, "MISSING_HASH");',
        'assert.equal(tryGenerateAdaptiveHarmony(null).ok, false);',
        'assert.equal(parseHex("#f60").value.normalized, "#FF6600");',
        "console.log('ESM import OK:', result.primary.normalized, result.shades[500]);",
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(temp, 'cjs-consumer.cjs'),
      [
        "const assert = require('node:assert/strict');",
        "const { ColorEngineError, generateAdaptiveHarmony, generateAdaptivePalette, tryGenerateAdaptiveHarmony } = require('adaptive-harmony');",
        "const { generateAdaptivePalette: generateAdaptivePaletteFromSubpath } = require('adaptive-harmony/palette');",
        'assert.equal(generateAdaptivePalette, generateAdaptivePaletteFromSubpath);',
        "const result = generateAdaptiveHarmony({ primary: '#f60' });",
        "assert.equal(result.primary.normalized, '#FF6600');",
        "assert.equal(result.shades[result.primary.assignedShade], '#FF6600');",
        'assert.equal(tryGenerateAdaptiveHarmony({ primary: "#GGGGGG" }).error.parseCode, "INVALID_CHARACTER");',
        'assert.throws(() => generateAdaptiveHarmony([]), ColorEngineError);',
        "console.log('CJS require OK:', result.primary.normalized, result.shades[50]);",
        '',
      ].join('\n'),
    );

    writeFileSync(
      join(temp, 'consumer.mts'),
      [
        "import { ALGORITHM_VERSION, ColorEngineError, SHADES, generateAdaptiveHarmony, generateAdaptivePalette, parseHex, tryGenerateAdaptiveHarmony } from 'adaptive-harmony';",
        "import { generateAdaptivePalette as generateAdaptivePaletteFromSubpath } from 'adaptive-harmony/palette';",
        "import type { AdaptiveHarmonyResult, ColorEngineErrorCode, ColorErrorCode, ParsedHex, ScaleIssue, ScaleIssueCode, Shade } from 'adaptive-harmony';",
        "import type { AdaptivePalette, PaletteOptions } from 'adaptive-harmony/palette';",
        '',
        'function check(condition: unknown): asserts condition { if (!condition) throw new Error("consumer assertion failed"); }',
        'const result: AdaptiveHarmonyResult = generateAdaptiveHarmony({ primary: "#6750A4" });',
        'const slot: Shade = result.primary.assignedShade;',
        'const warning: ScaleIssueCode | undefined = result.metadata.warnings[0]?.code;',
        'const issue: ScaleIssue = { code: "HUE_DRIFT", severity: "warning", message: "drift" };',
        'const engineCode: ColorEngineErrorCode = "INVALID_PRIMARY";',
        'const parseCode: ColorErrorCode = "MISSING_HASH";',
        'const hexParse = parseHex("#f60");',
        'const parsed: ParsedHex | undefined = hexParse.ok ? hexParse.value : undefined;',
        'const tried = tryGenerateAdaptiveHarmony({ primary: "#6750A4" });',
        'check(tried.ok);',
        'check(result.metadata.algorithmVersion === ALGORITHM_VERSION);',
        'check(SHADES.length === 11);',
        'check(new ColorEngineError(engineCode, "x", { parseCode }) instanceof Error);',
        'check(generateAdaptivePalette === generateAdaptivePaletteFromSubpath);',
        'const paletteOptions: PaletteOptions = { primary: "#6750A4" };',
        'const palette: AdaptivePalette = generateAdaptivePalette(paletteOptions);',
        'check(palette.mode === "adaptive-palette");',
        'console.log(result.mode, slot, warning, issue.code, parsed?.normalized, palette.roles.secondary.derivation.intendedHue);',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(temp, 'consumer.cts'),
      [
        "import { generateAdaptiveHarmony, generateAdaptivePalette, tryGenerateAdaptiveHarmony } from 'adaptive-harmony';",
        "import { generateAdaptivePalette as generateAdaptivePaletteFromSubpath } from 'adaptive-harmony/palette';",
        "import type { AdaptiveHarmonyResult } from 'adaptive-harmony';",
        "import type { AdaptivePalette } from 'adaptive-harmony/palette';",
        '',
        'function check(condition: unknown): asserts condition { if (!condition) throw new Error("consumer assertion failed"); }',
        'const result: AdaptiveHarmonyResult = generateAdaptiveHarmony({ primary: "#6750A4" });',
        'const tried = tryGenerateAdaptiveHarmony({ primary: "#f60" });',
        'check(tried.ok);',
        'check(generateAdaptivePalette === generateAdaptivePaletteFromSubpath);',
        'const palette: AdaptivePalette = generateAdaptivePalette({ primary: "#6750A4" });',
        'check(palette.mode === "adaptive-palette");',
        'console.log(result.mode, result.shades[700], result.metadata.warnings.length);',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(temp, 'tsconfig.json'),
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: [],
          },
          include: ['consumer.mts', 'consumer.cts'],
        },
        null,
        2,
      )}\n`,
    );

    run(process.execPath, ['esm-consumer.mjs'], temp, 'ESM consumer');
    run(process.execPath, ['cjs-consumer.cjs'], temp, 'CJS consumer');
    run(process.execPath, [repoTsc, '-p', 'tsconfig.json'], temp, 'TypeScript consumers');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  failures.push(`unexpected error: ${error instanceof Error ? error.stack : String(error)}`);
}

if (failures.length > 0) {
  console.error(`PACKAGE CONSUMER TEST FAILED (${failures.length}):`);
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
  process.exit(1);
}
console.log('PACKAGE CONSUMER TEST PASSED (ESM, CJS, and TypeScript consumers).');
