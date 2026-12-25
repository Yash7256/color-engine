/**
 * Extracts the README quick-start example and verifies its printed output
 * against the real output of the public API.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateAdaptiveHarmony } from '../../src/index';

const README = readFileSync(resolve(import.meta.dirname, '../../README.md'), 'utf8');

function fencedBlock(
  source: string,
  language: string,
  afterIndex = 0,
): { code: string; start: number } | undefined {
  const open = new RegExp(`\`\`\`${language}\\r?\\n([\\s\\S]*?)\`\`\``, 'u');
  const match = open.exec(source.slice(afterIndex));
  if (match === null) return undefined;
  return { code: match[1] as string, start: afterIndex + (match.index ?? 0) + match[0].length };
}

const quickStartIndex = README.indexOf('## Quick start');
const example = fencedBlock(README, 'ts', quickStartIndex);
const expected = fencedBlock(README, 'text', example?.start ?? 0);

describe('README doc-test', () => {
  it('contains a quick-start ts example and its printed output', () => {
    expect(example).toBeDefined();
    expect(expected).toBeDefined();
  });

  it('prints the same output as the real public API', () => {
    if (example === undefined || expected === undefined) {
      throw new Error('README quick-start example or expected output is missing.');
    }
    const printed: string[] = [];
    const fakeConsole = {
      log: (value: unknown) => {
        printed.push(String(value));
      },
    };
    const body = example.code
      .split(/\r?\n/u)
      .filter((line) => !/^\s*import\s/u.test(line))
      .join('\n');

    const run = new Function('generateAdaptiveHarmony', 'console', body) as (
      api: typeof generateAdaptiveHarmony,
      sink: typeof fakeConsole,
    ) => void;
    run(generateAdaptiveHarmony, fakeConsole);

    expect(printed.join('\n')).toBe(expected.code.trim());
    // Every inline `// ...` expectation beside a console.log must match too.
    const inline = example.code
      .split(/\r?\n/u)
      .map((line) => /^\s*console\.log\([^)]*\);\s*\/\/\s*(.*)$/u.exec(line))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => (match[1] as string).trim());
    expect(inline).toEqual(printed);
  });
});
