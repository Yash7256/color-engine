import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { generateAdaptiveHarmony, SHADES } from '../../dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

const t0 = performance.now();
const scratchRoot = process.argv[2];
const pwPath = process.argv[3];
const viteBin = process.argv[4];
if (!scratchRoot || !pwPath || !viteBin) {
  throw new Error('Usage: node scripts/audit/audit-stage6-consumers.mjs <scratchRoot> <pwPath> <viteBin>');
}

console.log('=== ITEM 5: EXTERNAL CONSUMERS ===');
console.log('scratchRoot:', scratchRoot);
console.log('pwPath:', pwPath);
console.log('viteBin:', viteBin);

const nodeExpected = generateAdaptiveHarmony({ primary: '#6750A4' });
console.log('Reference Node output (#6750A4): assignedShade=', nodeExpected.primary.assignedShade, 'shades=', JSON.stringify(nodeExpected.shades));

// 1. Pack tarball outside the repo
const tarDir = join(scratchRoot, 'tarball');
const npmCacheDir = join(scratchRoot, 'npm-cache');
rmSync(tarDir, { recursive: true, force: true });
mkdirSync(tarDir, { recursive: true });
mkdirSync(npmCacheDir, { recursive: true });
const packOut = execFileSync('npm', ['pack', '--pack-destination', tarDir, '--json'], {
  cwd: repoRoot,
  shell: process.platform === 'win32',
  encoding: 'utf8',
  env: { ...process.env, npm_config_cache: npmCacheDir },
});
const parsedPack = JSON.parse(packOut);
const packInfo = Array.isArray(parsedPack) ? parsedPack[0] : Object.values(parsedPack)[0];
const tarPath = join(tarDir, packInfo.filename);
console.log(`Packed tarball: ${tarPath} (size=${packInfo.size} bytes, unpacked=${packInfo.unpackedSize} bytes, files=${packInfo.files.length})`);

// Helper: unpack tarball into a consumer's node_modules/designers-room-engine
function installTarball(consumerDir) {
  const dest = join(consumerDir, 'node_modules', 'designers-room-engine');
  mkdirSync(dest, { recursive: true });
  execFileSync('tar', ['-xzf', tarPath, '-C', dest, '--strip-components=1'], { stdio: 'inherit' });
}

const results = [];

// 2. Consumer A: Node ESM
{
  const dir = join(scratchRoot, 'consumer-esm');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  installTarball(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'c-esm', type: 'module' }, null, 2));
  writeFileSync(join(dir, 'index.mjs'), `
import assert from 'node:assert/strict';
import { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, parseHex, ColorEngineError, COLOR_ERROR_MESSAGES, ALGORITHM_VERSION, SHADES } from 'designers-room-engine';
const r = generateAdaptiveHarmony({ primary: '#6750A4' });
assert.equal(r.primary.assignedShade, 700);
assert.equal(r.shades[500], '#9D85E7');
assert.equal(r.metadata.algorithmVersion, ALGORITHM_VERSION);
assert.equal(SHADES.length, 11);
assert.equal(Object.keys(COLOR_ERROR_MESSAGES).length, 5);
assert.equal(parseHex('#f60').ok, true);
assert.equal(tryGenerateAdaptiveHarmony({ primary: '#6750A4' }).ok, true);
assert.equal(new ColorEngineError('INVALID_OPTIONS', 'x') instanceof Error, true);
console.log('ESM_OK', JSON.stringify(r.shades));
`);
  const out = execFileSync(process.execPath, ['index.mjs'], { cwd: dir, encoding: 'utf8' }).trim();
  const ok = out.startsWith('ESM_OK') && out.includes(JSON.stringify(nodeExpected.shades));
  console.log(`[Node ESM] ${ok ? 'PASS' : 'FAIL'}: ${out.slice(0, 120)}...`);
  results.push({ consumer: 'Node ESM', ok });
}

// 3. Consumer B: Node CJS
{
  const dir = join(scratchRoot, 'consumer-cjs');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  installTarball(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'c-cjs', type: 'commonjs' }, null, 2));
  writeFileSync(join(dir, 'index.cjs'), `
const assert = require('node:assert/strict');
const { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, parseHex, ColorEngineError, COLOR_ERROR_MESSAGES, ALGORITHM_VERSION, SHADES } = require('designers-room-engine');
const r = generateAdaptiveHarmony({ primary: '#6750A4' });
assert.equal(r.primary.assignedShade, 700);
assert.equal(r.shades[500], '#9D85E7');
assert.equal(r.metadata.algorithmVersion, ALGORITHM_VERSION);
assert.equal(SHADES.length, 11);
assert.equal(Object.keys(COLOR_ERROR_MESSAGES).length, 5);
assert.equal(parseHex('#f60').ok, true);
assert.equal(tryGenerateAdaptiveHarmony({ primary: '#6750A4' }).ok, true);
assert.equal(new ColorEngineError('INVALID_OPTIONS', 'x') instanceof Error, true);
console.log('CJS_OK', JSON.stringify(r.shades));
`);
  const out = execFileSync(process.execPath, ['index.cjs'], { cwd: dir, encoding: 'utf8' }).trim();
  const ok = out.startsWith('CJS_OK') && out.includes(JSON.stringify(nodeExpected.shades));
  console.log(`[Node CJS] ${ok ? 'PASS' : 'FAIL'}: ${out.slice(0, 120)}...`);
  results.push({ consumer: 'Node CJS', ok });
}

const tscBin = join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

// 4. Consumer C: TypeScript moduleResolution: NodeNext (ESM + CJS)
{
  const dir = join(scratchRoot, 'consumer-ts-nodenext');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  installTarball(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'c-ts-nn', type: 'module' }, null, 2));
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ['index.ts', 'index.cts'],
  }, null, 2));
  writeFileSync(join(dir, 'index.ts'), `
import {
  generateAdaptiveHarmony,
  tryGenerateAdaptiveHarmony,
  parseHex,
  ColorEngineError,
  COLOR_ERROR_MESSAGES,
  ALGORITHM_VERSION,
  SHADES,
  type Shade,
  type AdaptiveHarmonyResult,
  type ScaleIssue,
  type ScaleIssueCode,
  type ScaleIssueSeverity,
  type ParseHexResult,
  type ParsedHex,
  type ColorError,
  type ColorErrorCode,
} from 'designers-room-engine';

const r: AdaptiveHarmonyResult = generateAdaptiveHarmony({ primary: '#6750A4' });
const shade: Shade = r.primary.assignedShade;
const p: ParseHexResult = parseHex('#f60');
const parsed: ParsedHex | null = p.ok ? p.value : null;
const err: ColorError | null = p.ok ? null : p.error;
const ec: ColorErrorCode | null = err ? err.code : null;
const t = tryGenerateAdaptiveHarmony({ primary: '#1A73E8' });
const iss: readonly ScaleIssue[] | undefined = t.ok ? undefined : t.error.issues;
const sc: ScaleIssueCode | undefined = iss?.[0]?.code;
const ss: ScaleIssueSeverity | undefined = iss?.[0]?.severity;
const e = new ColorEngineError('INVALID_OPTIONS', 'msg');
void [shade, parsed, ec, sc, ss, e, COLOR_ERROR_MESSAGES, ALGORITHM_VERSION, SHADES];
`);
  writeFileSync(join(dir, 'index.cts'), `
import { generateAdaptiveHarmony, type AdaptiveHarmonyResult } from 'designers-room-engine';
const r: AdaptiveHarmonyResult = generateAdaptiveHarmony({ primary: '#6750A4' });
void r;
`);
  try {
    execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    console.log('[TS NodeNext] PASS (strict + skipLibCheck:false, ESM+CJS clean)');
    results.push({ consumer: 'TS NodeNext', ok: true });
  } catch (err) {
    console.log('[TS NodeNext] FAIL:', err.stdout || err.stderr || err.message);
    results.push({ consumer: 'TS NodeNext', ok: false, error: err.stdout || err.stderr });
  }
}

// 5. Consumer D: TypeScript moduleResolution: Bundler
{
  const dir = join(scratchRoot, 'consumer-ts-bundler');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  installTarball(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'c-ts-bundler', type: 'module' }, null, 2));
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ['index.ts'],
  }, null, 2));
  writeFileSync(join(dir, 'index.ts'), `
import {
  generateAdaptiveHarmony,
  tryGenerateAdaptiveHarmony,
  parseHex,
  ColorEngineError,
  COLOR_ERROR_MESSAGES,
  ALGORITHM_VERSION,
  SHADES,
  type Shade,
  type AdaptiveHarmonyResult,
  type ScaleIssue,
  type ScaleIssueCode,
  type ScaleIssueSeverity,
  type ParseHexResult,
  type ColorError,
  type ColorErrorCode,
} from 'designers-room-engine';
const r: AdaptiveHarmonyResult = generateAdaptiveHarmony({ primary: '#6750A4' });
const s: Shade = r.primary.assignedShade;
const p: ParseHexResult = parseHex('#f60');
const t = tryGenerateAdaptiveHarmony({ primary: '#1A73E8' });
const c: ColorErrorCode | undefined = p.ok ? undefined : p.error.code;
const errObj: ColorError | undefined = p.ok ? undefined : p.error;
const i: ScaleIssue | undefined = t.ok ? undefined : t.error.issues?.[0];
const ic: ScaleIssueCode | undefined = i?.code;
const is: ScaleIssueSeverity | undefined = i?.severity;
void [s, c, errObj, ic, is, ColorEngineError, COLOR_ERROR_MESSAGES, ALGORITHM_VERSION, SHADES];
`);
  try {
    execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    console.log('[TS Bundler] PASS (strict + skipLibCheck:false)');
    results.push({ consumer: 'TS Bundler', ok: true });
  } catch (err) {
    console.log('[TS Bundler] FAIL:', err.stdout || err.stderr || err.message);
    results.push({ consumer: 'TS Bundler', ok: false, error: err.stdout || err.stderr });
  }
}

// 6. Consumer E: Vite browser app built & rendered in headless Chromium
{
  const dir = join(scratchRoot, 'consumer-vite');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  installTarball(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'c-vite', type: 'module', private: true }, null, 2));
  writeFileSync(join(dir, 'index.html'), `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Vite Consumer</title></head>
<body>
  <div id="app"></div>
  <script type="module" src="/src/main.js"></script>
</body>
</html>`);
  writeFileSync(join(dir, 'src', 'main.js'), `
import { generateAdaptiveHarmony, SHADES } from 'designers-room-engine';
const result = generateAdaptiveHarmony({ primary: '#6750A4' });
const root = document.getElementById('app');
const list = document.createElement('ul');
list.id = 'shades';
for (const shade of SHADES) {
  const li = document.createElement('li');
  li.dataset.shade = String(shade);
  li.dataset.hex = result.shades[shade];
  li.textContent = shade + ': ' + result.shades[shade];
  li.style.background = result.shades[shade];
  list.appendChild(li);
}
root.appendChild(list);
window.__scaleResult = result;
`);

  if (!existsSync(viteBin)) {
    console.log('[Vite browser] SKIP/FAIL: vite not found at', viteBin);
    results.push({ consumer: 'Vite browser', ok: false, error: 'vite missing' });
  } else {
    execFileSync(process.execPath, [viteBin, 'build'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    const assetsDir = join(dir, 'dist', 'assets');
    const assets = readdirSync(assetsDir);
    const jsAssets = assets.filter((f) => f.endsWith('.js'));
    const sizes = jsAssets.map((f) => {
      const buf = readFileSync(join(assetsDir, f));
      return { file: f, bytes: buf.length };
    });
    console.log('[Vite build] chunks:', JSON.stringify(sizes));

    // Serve dist/ and open in headless Chromium
    const distDir = join(dir, 'dist');
    const server = createServer((req, res) => {
      const rel = req.url === '/' ? '/index.html' : req.url.split('?')[0];
      const filePath = join(distDir, rel);
      if (!existsSync(filePath)) { res.writeHead(404); res.end(); return; }
      const ext = filePath.split('.').pop();
      const ct = ext === 'html' ? 'text/html' : ext === 'js' ? 'application/javascript' : 'application/octet-stream';
      res.writeHead(200, { 'content-type': ct });
      res.end(readFileSync(filePath));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const pw = require(pwPath);
    const browser = await pw.chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const consoleErrors = [];
      page.on('pageerror', (e) => consoleErrors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
      const rendered = await page.evaluate(() => {
        const out = {};
        for (const li of document.querySelectorAll('#shades li')) {
          out[li.dataset.shade] = li.dataset.hex;
        }
        return { out, result: window.__scaleResult };
      });
      const equalShades = JSON.stringify(rendered.out) === JSON.stringify(nodeExpected.shades);
      const equalFull = JSON.stringify(rendered.result) === JSON.stringify(nodeExpected);
      console.log(`[Vite browser] equalShades=${equalShades} equalFull=${equalFull} consoleErrors=${consoleErrors.length}`);
      console.log('[Vite browser] rendered shades:', JSON.stringify(rendered.out));
      results.push({ consumer: 'Vite browser', ok: equalShades && equalFull && consoleErrors.length === 0, chunks: sizes });
    } finally {
      await browser.close();
      server.close();
    }
  }
}

console.log('\n=== ITEM 5 SUMMARY ===');
for (const r of results) console.log(`  ${r.consumer}: ${r.ok ? 'PASS' : 'FAIL'}${r.error ? ' ' + r.error : ''}`);
console.log(`ITEM5 total time: ${((performance.now() - t0) / 1000).toFixed(2)}s`);
