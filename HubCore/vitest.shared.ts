import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { configDefaults, defineConfig, defineProject, mergeConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * Shared Vitest config for every HubCore project.
 *
 * Nest resolves constructor dependencies from the decorator metadata that swc emits, so the swc plugin must keep
 * legacyDecorator + decoratorMetadata on; with them off, injection silently yields undefined.
 * The path aliases mirror tsconfig.json.
 */
export const sharedConfig = defineConfig({
  plugins: [
    swc.vite({
      tsconfigFile: false,
      jsc: {
        target: 'es2024',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        keepClassNames: true,
      },
    }),
  ],
  resolve: {
    alias: [
      { find: /^@plt\/([^/]+)$/, replacement: `${root}libs/plt/$1/src/index.ts` },
      { find: /^@mod\/([^/]+)$/, replacement: `${root}libs/modules/$1/src/index.ts` },
      { find: /^@int\/([^/]+)$/, replacement: `${root}libs/integrations/$1/src/index.ts` },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    // Tests against real Kafka, RabbitMQ and Redis containers run only with `pnpm test:infra` (ADR-0009).
    exclude: [...configDefaults.exclude, ...(process.env.HUB_TEST_INFRA === '1' ? [] : ['**/*.infra.test.ts'])],
    restoreMocks: true,
    // Integration tests start a PostgreSQL container in beforeAll.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});

/**
 * Config for a project with database tests: one shared PostgreSQL container for the run (libs/plt/testing
 * global-setup.ts); each test file clones its own database with startTestDb().
 */
export const dbTestProject = (name: string) =>
  mergeConfig(
    sharedConfig,
    defineProject({ test: { name, globalSetup: [`${root}libs/plt/testing/src/global-setup.ts`] } }),
  );
