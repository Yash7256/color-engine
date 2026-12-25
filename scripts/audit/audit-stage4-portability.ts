import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

interface Match {
  file: string;
  line: number;
  text: string;
}

const root = fileURLToPath(new URL('../src', import.meta.url));
const workspace = fileURLToPath(new URL('..', import.meta.url));
const started = performance.now();

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(fullPath));
    else if (entry.name.endsWith('.ts')) files.push(fullPath);
  }
  return files;
}

const sourceFiles = walk(root).sort();
const lines: Array<{ file: string; line: number; text: string }> = [];
for (const file of sourceFiles) {
  const content = readFileSync(file, 'utf8');
  content.split(/\r?\n/).forEach((text, index) => {
    lines.push({ file: relative(workspace, file).replaceAll('\\', '/'), line: index + 1, text });
  });
}

const checks: Array<{ name: string; pattern: RegExp }> = [
  {
    name: 'node-or-browser globals',
    pattern: /\b(?:process|require|globalThis|window|document|navigator|Buffer|__dirname|__filename|node:|console|performance|setTimeout|setInterval|fetch)\b/,
  },
  {
    name: 'nondeterministic APIs',
    pattern: /\b(?:Date|Math\.random|crypto)\b/,
  },
  {
    name: 'post-ES2022 array/object APIs',
    pattern: /\.(?:at|findLast|findLastIndex|toSorted|toReversed|toSpliced|with)\s*\(|\b(?:Object\.hasOwn|Object\.groupBy|structuredClone|Array\.fromAsync|Promise\.withResolvers|RegExp\.escape)\b/,
  },
  {
    name: 'runtime module references',
    pattern: /\b(?:module\.exports|exports\.[A-Za-z_$])/,
  },
];

console.log(`=== D3: portability scan (${sourceFiles.length} source files, ${lines.length} lines) ===`);
let failures = 0;

for (const check of checks) {
  const matches: Match[] = [];
  for (const entry of lines) {
    if (check.pattern.test(entry.text)) matches.push(entry);
  }
  console.log(`${check.name}: ${matches.length} matches`);
  for (const match of matches.slice(0, 10)) {
    console.log(`  ${match.file}:${match.line}: ${match.text.trim()}`);
  }
  if (matches.length > 10) console.log(`  ... ${matches.length - 10} more`);
  if (matches.length > 0) failures += 1;
}

const importPattern = /^\s*import\s[\s\S]*?\sfrom\s+['"]([^'"]+)['"]/gm;
const externalImports: Match[] = [];
for (const file of sourceFiles) {
  const content = readFileSync(file, 'utf8');
  const displayName = relative(workspace, file).replaceAll('\\', '/');
  for (const match of content.matchAll(importPattern)) {
    if (match[1]?.startsWith('.')) continue;
    const line = content.slice(0, match.index).split(/\r?\n/).length;
    externalImports.push({ file: displayName, line, text: match[0].split(/\r?\n/)[0]?.trim() ?? '' });
  }
}
console.log(`external import specifiers in src: ${externalImports.length}`);
for (const match of externalImports) {
  console.log(`  ${match.file}:${match.line}: ${match.text.trim()}`);
}
if (externalImports.length > 0) failures += 1;

const packageJson = JSON.parse(readFileSync(join(workspace, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  engines?: Record<string, string>;
};
const runtimeDependencies = Object.keys(packageJson.dependencies ?? {});
console.log(`runtime dependencies: ${runtimeDependencies.length}`);
if (runtimeDependencies.length > 0) {
  console.log(`  ${runtimeDependencies.join(', ')}`);
  failures += 1;
}

const tsconfig = readFileSync(join(workspace, 'tsconfig.json'), 'utf8');
const targetMatches = /"target"\s*:\s*"([^"]+)"/.exec(tsconfig);
const target = targetMatches?.[1] ?? 'unknown';
console.log(`TypeScript target: ${target}`);
if (target !== 'ES2022') failures += 1;

console.log(`Node engine: ${packageJson.engines?.node ?? 'unspecified'}`);
console.log(`Total time: ${((performance.now() - started) / 1000).toFixed(3)}s`);
console.log(`FINAL: ${failures === 0 ? 'PASS' : `FAIL (${failures} checks with matches)`}`);
