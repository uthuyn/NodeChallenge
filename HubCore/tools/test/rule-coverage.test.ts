/**
 * Every business rule in the module specs (docs/modules/<prefix>/README.md and business-rules.md) has at least one
 * HubCore test whose name carries its id (CLAUDE.md: "One test per BR-* rule, with the rule id in the test name"),
 * and no test names a rule the docs do not define.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const core = fileURLToPath(new URL('../../', import.meta.url));
const docs = join(core, '../docs/modules');
const RULE = /BR-[A-Z]{3}-\d{2}/g;

const files = (dir: string, keep: (f: string) => boolean): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, keep) : keep(path) ? [path] : [];
  });

/** Rules are defined in table rows that start with the id: `| BR-SCH-04 |` or `| **BR-SCH-04** |`. */
const defined = new Set(
  files(docs, (f) => f.endsWith('.md'))
    .flatMap((f) => readFileSync(f, 'utf8').split('\n'))
    .filter((line) => /^\|\s*(\*\*)?BR-[A-Z]{3}-\d{2}/.test(line))
    .map((line) => line.match(RULE)![0]),
);

/** Ids named in test titles: `it('BR-SCH-04 …'` / `describe(…)` / `test(…)`, with any quote style. */
const tested = new Set(
  files(core, (f) => f.endsWith('.test.ts'))
    .flatMap((f) => [
      ...readFileSync(f, 'utf8').matchAll(/\b(?:it|test|describe)(?:\.each\([^)]*\))?\(\s*(['"`])(.*?)\1/gs),
    ])
    .flatMap((m) => m[2]!.match(RULE) ?? []),
);

describe('business rule coverage', () => {
  it('finds the rules in the docs', () => {
    expect(defined.size).toBeGreaterThanOrEqual(15);
  });

  it('every documented rule has a test named after it', () => {
    expect([...defined].filter((id) => !tested.has(id)).sort()).toEqual([]);
  });

  it('every rule a test names is documented', () => {
    expect([...tested].filter((id) => !defined.has(id)).sort()).toEqual([]);
  });
});
