// Fails when src/lib/api/generated is not what orval makes from HubCore's openapi.json (run `pnpm api:generate`).
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const committed = 'src/lib/api/generated';
// Same depth as the committed folder, so orval writes the same relative import of the fetch mutator.
const fresh = 'src/lib/api/.generated-check';
rmSync(fresh, { recursive: true, force: true });
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

try {
  execFileSync('pnpm', ['exec', 'orval', '--config', 'orval.config.ts'], {
    env: { ...process.env, ORVAL_OUT: fresh },
    stdio: 'ignore',
  });
  const want = new Map(files(fresh).map((f) => [relative(fresh, f), readFileSync(f, 'utf8')]));
  const have = new Map(files(committed).map((f) => [relative(committed, f), readFileSync(f, 'utf8')]));
  const stale = [...new Set([...want.keys(), ...have.keys()])].filter((f) => want.get(f) !== have.get(f));
  if (stale.length > 0) {
    console.error(
      `Generated API client is stale (${stale.length} files), run \`pnpm api:generate\`:\n  ${stale.join('\n  ')}`,
    );
    process.exit(1);
  }
  console.log(`generated API client matches openapi.json (${have.size} files)`);
} finally {
  rmSync(fresh, { recursive: true, force: true });
}
