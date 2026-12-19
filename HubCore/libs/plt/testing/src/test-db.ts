import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { inject } from 'vitest';
import { migrate } from './migrate.js';

export interface TestDb {
  /** As the owner of the schema (migrations, fixtures that need it). */
  url: string;
  /** As the runtime role `hub_app` (D-40): what the apps use, so tests prove its grants are enough. */
  appUrl: string;
  stop(): Promise<void>;
}

/** Test-only password of the runtime role; the real one comes from APP_DB_PASSWORD (`pnpm db:app-role`). */
export const TEST_APP_ROLE_PASSWORD = 'hub_app';

/** Lets `hub_app` log in on a test server (roles are per server, so once is enough). */
export async function enableAppRole(ownerUrl: string): Promise<void> {
  await admin(ownerUrl, (c) => c.query(`ALTER ROLE hub_app WITH LOGIN PASSWORD '${TEST_APP_ROLE_PASSWORD}'`));
}

const asAppRole = (url: string): string => {
  const u = new URL(url);
  u.username = 'hub_app';
  u.password = TEST_APP_ROLE_PASSWORD;
  return u.toString();
};

async function admin<T>(adminUrl: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * A fresh, migrated PostgreSQL 18 database for one test file.
 * With the shared server of global-setup.ts (projects configured with `dbTestProject`): a clone of the migrated
 * template. Without it: a container of its own (slower, same result).
 */
export async function startTestDb(): Promise<TestDb> {
  const adminUrl = inject('testDbAdminUrl');
  if (adminUrl) {
    const name = `t_${randomUUID().replaceAll('-', '')}`;
    await admin(adminUrl, (c) => c.query(`CREATE DATABASE ${name} TEMPLATE hub`));
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    return {
      url: url.toString(),
      appUrl: asAppRole(url.toString()),
      stop: () => admin(adminUrl, async (c) => void (await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`))),
    };
  }

  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase('hub')
    .withUsername('hub')
    .withPassword('hub')
    .start();
  try {
    await migrate(container.getConnectionUri());
    await enableAppRole(container.getConnectionUri());
  } catch (error) {
    await container.stop();
    throw error;
  }
  return {
    url: container.getConnectionUri(),
    appUrl: asAppRole(container.getConnectionUri()),
    stop: async () => void (await container.stop()),
  };
}
