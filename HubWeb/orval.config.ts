import { defineConfig } from 'orval';

/**
 * Typed client, TanStack Query hooks and MSW handlers from HubCore's OpenAPI document (ADR-0011).
 * `pnpm api:generate` after HubCore runs `pnpm openapi:export`; a test fails when the output is stale.
 */
/** `api:check` generates into a temporary folder and compares it with the committed output. */
const OUT = process.env.ORVAL_OUT ?? 'src/lib/api/generated';

export default defineConfig({
  hubcore: {
    input: { target: '../HubCore/openapi/openapi.json' },
    output: {
      mode: 'tags-split',
      target: `${OUT}/endpoints`,
      schemas: `${OUT}/model`,
      client: 'react-query',
      httpClient: 'fetch',
      mock: { generators: [{ type: 'msw', delay: false }] },
      clean: true,
      headers: true,
      override: {
        mutator: { path: 'src/lib/api/http.ts', name: 'http' },
        // GET → query hooks, POST → mutation hooks (orval's default); header parameters become function arguments.
        query: { signal: true },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
});
