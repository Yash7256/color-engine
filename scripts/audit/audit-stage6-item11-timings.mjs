import { spawnSync } from 'node:child_process';

const scripts = [
  ['build', 'pnpm', ['run', 'build']],
  ['typecheck', 'pnpm', ['run', 'typecheck']],
  ['lint', 'pnpm', ['run', 'lint']],
  ['format:check', 'pnpm', ['run', 'format:check']],
  ['test', 'pnpm', ['run', 'test']],
  ['test:coverage', 'pnpm', ['run', 'test:coverage']],
  ['test:package', 'pnpm', ['run', 'test:package']],
  ['examples', 'pnpm', ['run', 'examples']],
];

console.log('=== ITEM 11: PACKAGE SCRIPT WALL TIMES ===');
for (const [name, cmd, args] of scripts) {
  const t0 = performance.now();
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 180_000,
    env: { ...process.env, npm_config_cache: 'C:\\Users\\Friday\\.gemini\\antigravity\\brain\\c90afde5-93ff-4eea-9a4b-b05d76d8314c\\scratch\\npm-cache' },
  });
  const elapsed = (performance.now() - t0) / 1000;
  console.log(`${name}: exit=${r.status} time=${elapsed.toFixed(2)}s`);
  if (r.status !== 0) {
    const tail = ((r.stdout ?? '') + '\n' + (r.stderr ?? '')).trim().split('\n').slice(-6).join(' | ');
    console.log(`  output: ${tail.slice(0, 400)}`);
  }
}
