import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const workspaceRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** Applies every migration with `prisma migrate deploy`, so tests use the real schema incl. CHECK and EXCLUDE. */
export async function migrate(databaseUrl: string): Promise<void> {
  await run('node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: workspaceRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
