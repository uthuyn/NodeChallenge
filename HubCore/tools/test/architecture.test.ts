/**
 * Architecture rules that lint cannot see (docs/architecture/conventions.md §4):
 * - every table and Prisma model carries a known module prefix, in that module's schema file;
 * - foreign keys across modules (kept while all modules share one database, decision D-24) point only along the
 *   allowed directions and use ON DELETE RESTRICT; the test prints them, the list to drop when a module moves out.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const PREFIXES = ['dlr', 'wks', 'cat', 'cus', 'sch', 'plt'];

const migrationsDir = join(root, 'prisma/migrations');
const migrationSql = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ name: e.name, sql: readFileSync(join(migrationsDir, e.name, 'migration.sql'), 'utf8') }));

const schemaDir = join(root, 'prisma/schema');
const schemaFiles = readdirSync(schemaDir).filter((f) => f.endsWith('.prisma'));

const prefixOf = (table: string) => table.split('_')[0]!;

/** Which modules a module's tables may reference (same direction as the code dependencies). */
const ALLOWED_FK_TARGETS: Record<string, string[]> = {
  sch: ['dlr', 'wks', 'cat', 'cus'],
  wks: ['dlr'],
  cat: ['wks'],
  dlr: [],
  cus: [],
  plt: [],
};

const foreignKeys = migrationSql.flatMap((m) =>
  [
    ...m.sql.matchAll(
      /ALTER TABLE "(\w+)" ADD CONSTRAINT "(\w+)" FOREIGN KEY \(([^)]*)\) REFERENCES "(\w+)"\s*\(([^)]*)\)([^;]*);/g,
    ),
  ].map((x) => ({
    migration: m.name,
    name: x[2]!,
    from: x[1]!,
    to: x[4]!,
    onDelete: /ON DELETE (RESTRICT|CASCADE|SET NULL|SET DEFAULT|NO ACTION)/.exec(x[6]!)?.[1] ?? 'NO ACTION',
  })),
);

describe('architecture', () => {
  it('every created table has a known module prefix', () => {
    const tables = migrationSql.flatMap((m) => [...m.sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((x) => x[1]!));
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) expect(PREFIXES, `table ${table}`).toContain(prefixOf(table));
  });

  it('D-24 cross-module foreign keys follow the allowed directions and restrict deletes', () => {
    const crossing = foreignKeys.filter((fk) => prefixOf(fk.from) !== prefixOf(fk.to));
    expect(crossing.length).toBeGreaterThan(0);
    for (const fk of crossing) {
      const from = prefixOf(fk.from);
      expect(ALLOWED_FK_TARGETS[from], `${fk.name}: ${from} may not reference ${prefixOf(fk.to)}`).toContain(
        prefixOf(fk.to),
      );
      expect(fk.onDelete, `${fk.name} must be ON DELETE RESTRICT`).toBe('RESTRICT');
    }
    // The list a module split starts from (docs/architecture/expansion-plan.md).
    console.info(
      'Cross-module foreign keys:\n' + crossing.map((fk) => `  ${fk.from} -> ${fk.to}  (${fk.name})`).join('\n'),
    );
  });

  it('each schema file holds only the models of its own module', () => {
    for (const file of schemaFiles.filter((f) => f !== 'schema.prisma')) {
      const prefix = file.replace('.prisma', '');
      expect(PREFIXES, `schema file ${file}`).toContain(prefix);
      const text = readFileSync(join(schemaDir, file), 'utf8');
      for (const [, model, table] of text.matchAll(/model (\w+) \{[\s\S]*?@@map\("(\w+)"\)/g)) {
        expect(prefixOf(table!), `table of ${model} in ${file}`).toBe(prefix);
        expect(model!.toLowerCase().startsWith(prefix), `model ${model} in ${file}`).toBe(true);
      }
    }
  });
});
