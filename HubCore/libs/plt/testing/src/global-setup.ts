/**
 * Vitest global setup for projects with database tests: one PostgreSQL 18 container per test run, migrated once
 * into the template database `hub`. Each test file then clones its own database from it (startTestDb), which takes
 * well under a second, instead of starting a container per file.
 */
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { migrate } from './migrate.js';
import { enableAppRole } from './test-db.js';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Superuser URL of the shared test server, database `postgres` (never the template). */
    testDbAdminUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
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
  const admin = new URL(container.getConnectionUri());
  admin.pathname = '/postgres';
  project.provide('testDbAdminUrl', admin.toString());
  return async () => void (await container.stop());
}
