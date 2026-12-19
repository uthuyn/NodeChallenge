/**
 * The runtime role (D-40): the apps connect as `hub_app`, which reads and writes rows but cannot change the schema.
 * Every other e2e test already runs the API as this role, which shows its rights are enough; this file shows what it
 * cannot do.
 */
import { startTestDb, type TestDb } from '@plt/testing';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let db: TestDb;
let app: pg.Client;
let owner: pg.Client;
beforeAll(async () => {
  db = await startTestDb();
  app = new pg.Client({ connectionString: db.appUrl });
  owner = new pg.Client({ connectionString: db.url });
  await Promise.all([app.connect(), owner.connect()]);
});
afterAll(async () => {
  await Promise.all([app?.end(), owner?.end()]);
  await db?.stop();
});

/** The SQLSTATE of the statement's error, or 'ok'. 42501 = insufficient_privilege. */
const run = (sql: string) =>
  app.query(sql).then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  );

describe('runtime role hub_app (D-40)', () => {
  it('cannot create, alter, drop or truncate anything', async () => {
    expect(await run('CREATE TABLE intruder (id int)')).toBe('42501');
    expect(await run('ALTER TABLE sch_appointment DROP CONSTRAINT sch_appointment_technician_no_overlap')).toBe(
      '42501',
    );
    expect(await run('DROP TABLE sch_appointment')).toBe('42501');
    expect(await run('TRUNCATE sch_appointment')).toBe('42501');
    expect(await run('CREATE INDEX intruder_idx ON sch_appointment (status)')).toBe('42501');
    expect(await run('DROP FUNCTION sch_next_reference()')).toBe('42501');
  });

  it('cannot read or rewrite the migration history', async () => {
    expect(await run('SELECT * FROM _prisma_migrations')).toBe('42501');
    expect(await run('DELETE FROM _prisma_migrations')).toBe('42501');
  });

  it('may read and write rows and use the sequences and functions the API needs', async () => {
    expect(await run('SELECT count(*) FROM dlr_dealership')).toBe('ok');
    expect(await run('SELECT sch_next_reference()')).toBe('ok');
    expect(await run(`SELECT pg_advisory_xact_lock(hashtextextended('sch:x', 0))`)).toBe('ok');
  });

  it('has read and write rights on every application table, including those of later migrations', async () => {
    const { rows } = await owner.query<{ table_name: string; ok: boolean }>(`
      SELECT table_name,
             -- One right per call: with a list, has_table_privilege is true when ANY of them is held.
             (SELECT bool_and(has_table_privilege('hub_app', format('public.%I', table_name), p))
                FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p) AS ok
        FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.filter((r) => !r.ok).map((r) => r.table_name)).toEqual([]);
  });
});
