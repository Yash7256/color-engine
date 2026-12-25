/**
 * Doc-test: every name exported from the public root (`src/index.ts`) —
 * values at runtime and types parsed from the export statements — must be
 * documented in README.md or docs/ALGORITHM.md.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from '../../src/index';

const root = resolve(import.meta.dirname, '../..');
const docs = [
  readFileSync(resolve(root, 'README.md'), 'utf8'),
  readFileSync(resolve(root, 'docs/ALGORITHM.md'), 'utf8'),
].join('\n');

const entrySource = readFileSync(resolve(root, 'src/index.ts'), 'utf8');

function exportedTypeNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/export\s+type\s+\{([^}]*)\}/gsu)) {
    for (const part of (match[1] ?? '').split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/u, '')
        .trim();
      if (name !== '') {
        names.push(name);
      }
    }
  }
  return names;
}

function isDocumented(name: string): boolean {
  return new RegExp(`\\b${name}\\b`, 'u').test(docs);
}

describe('exported names are documented', () => {
  it('documents every runtime value export', () => {
    const missing = Object.keys(api).filter((name) => !isDocumented(name));
    expect(missing).toEqual([]);
  });

  it('documents every exported type name', () => {
    const names = exportedTypeNames(entrySource);
    expect(names.length).toBeGreaterThan(0);
    const missing = names.filter((name) => !isDocumented(name));
    expect(missing).toEqual([]);
  });
});
