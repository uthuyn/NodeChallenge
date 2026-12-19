import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { exportOpenApi, OPENAPI_FILE } from '../src/openapi-export.js';

describe('openapi/openapi.json (ADR-0011)', () => {
  it('matches the API; run `pnpm openapi:export` after changing an endpoint or schema', async () => {
    const committed = JSON.parse(await readFile(OPENAPI_FILE, 'utf8'));
    expect(committed).toEqual(await exportOpenApi());
  });

  /** Just the parts of an OpenAPI operation these checks read. */
  interface Operation {
    parameters?: Array<{ name: string; schema?: unknown }>;
    responses?: Record<string, { headers?: Record<string, { schema?: unknown }> }>;
  }

  it('is valid where generators are strict: every parameter and response header has a schema', async () => {
    const doc = await exportOpenApi();
    const missing: string[] = [];
    for (const [path, ops] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(ops as Record<string, Operation>)) {
        for (const p of op.parameters ?? []) if (!p.schema) missing.push(`${method} ${path} parameter ${p.name}`);
        for (const [status, r] of Object.entries(op.responses ?? {})) {
          for (const [name, h] of Object.entries(r.headers ?? {})) {
            if (!h.schema) missing.push(`${method} ${path} ${status} header ${name}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('every $ref points at an existing component schema', async () => {
    const doc = await exportOpenApi();
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]!);
    const known = new Set(Object.keys(doc.components?.schemas ?? {}).map((n) => `#/components/schemas/${n}`));
    expect(refs.length).toBeGreaterThan(0);
    expect([...new Set(refs)].filter((r) => !known.has(r))).toEqual([]);
  });
});
