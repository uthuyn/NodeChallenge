/**
 * The sch error codes in code and in docs/modules/sch/README.md ("Errors") must match: same codes, same HTTP status,
 * same message. A code added on one side only fails here (docs/architecture/errors.md rule 6).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCH_ERRORS } from '../../src/domain/errors.js';

const doc = readFileSync(new URL('../../../../../../docs/modules/sch/README.md', import.meta.url), 'utf8');
const section = doc.slice(doc.indexOf('## Errors'), doc.indexOf('\n## ', doc.indexOf('## Errors') + 1));
const documented = [
  ...section.matchAll(/^\| `(sch\.[a-z_]+)` \| (\d{3}) \| (?:[^|\\]|\\.)* \| ((?:[^|\\]|\\.)+) \|/gm),
].map((m) => ({
  code: m[1]!,
  status: Number(m[2]),
  message: m[3]!.trim(),
}));

describe('sch error catalog ↔ docs', () => {
  it('documents exactly the codes the module defines, with the same status and message', () => {
    expect(documented.length).toBeGreaterThan(0);
    const inCode = Object.entries(SCH_ERRORS).map(([code, e]) => ({ code, status: e.status, message: e.message }));
    expect(inCode.sort((a, b) => a.code.localeCompare(b.code))).toEqual(
      documented.sort((a, b) => a.code.localeCompare(b.code)),
    );
  });
});
