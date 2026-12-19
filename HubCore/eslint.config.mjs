// @ts-check
import js from '@eslint/js';
import nx from '@nx/eslint-plugin';
import prettier from 'eslint-config-prettier';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

// Module layers (docs/architecture/conventions.md): master data depends on platform only;
// the workflow module (sch) may use master-data modules through their public index.ts.
const MASTER_DATA = ['dlr', 'wks', 'cat', 'cus'];
const WORKFLOW = ['sch'];
const scope = (p) => `scope:${p}`;

const deepImports = {
  group: ['@mod/*/**', '@plt/*/**', '@int/*/**'],
  message: 'Import another lib only through its public index.ts (@mod/<prefix>, @plt/<name>, @int/<name>).',
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.nx/**', '**/coverage/**', '**/tmp/**', '**/generated/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.mjs'],
    plugins: { '@nx': nx, 'import-x': importX },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ project: './tsconfig.json' })],
    },
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: false,
          allow: [],
          depConstraints: [
            { sourceTag: 'type:app', onlyDependOnLibsWithTags: ['*'] },
            { sourceTag: 'type:platform', onlyDependOnLibsWithTags: ['type:platform'] },
            { sourceTag: 'type:integration', onlyDependOnLibsWithTags: ['type:platform'] },
            { sourceTag: 'layer:master-data', onlyDependOnLibsWithTags: ['type:platform'] },
            { sourceTag: 'layer:workflow', onlyDependOnLibsWithTags: ['type:platform', 'layer:master-data'] },
            ...MASTER_DATA.map((p) => ({ sourceTag: scope(p), onlyDependOnLibsWithTags: ['scope:plt', scope(p)] })),
            ...WORKFLOW.map((p) => ({
              sourceTag: scope(p),
              onlyDependOnLibsWithTags: ['scope:plt', scope(p), ...MASTER_DATA.map(scope)],
            })),
          ],
        },
      ],
      'no-restricted-imports': ['error', { patterns: [deepImports] }],
      'import-x/no-cycle': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Prisma only in a module's data/ layer (domain and api stay storage-free).
    files: ['libs/modules/*/src/**/*.ts'],
    ignores: ['libs/modules/*/src/data/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            deepImports,
            { group: ['@plt/db', '@prisma/*'], message: "Prisma is used only in a module's data/ layer." },
          ],
        },
      ],
    },
  },
  {
    // domain/ is pure: no HTTP, no storage, no other layer of its own module, no wall clock (.claude/rules/backend.md).
    files: ['libs/modules/*/src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            deepImports,
            { group: ['@plt/db', '@prisma/*'], message: "Prisma is used only in a module's data/ layer." },
            {
              group: ['fastify', '@fastify/*', '@nestjs/platform-*', '@plt/http'],
              message: 'domain/ has no HTTP: map requests and responses in api/.',
            },
            {
              group: ['**/api/**', '**/data/**'],
              message: 'domain/ owns ports; api/ and data/ depend on domain, not the other way.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'domain/ gets the current time as an argument or from the injected Clock, never new Date().',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'domain/ gets the current time as an argument or from the injected Clock, never Date.now().',
        },
      ],
    },
  },
  {
    // Test-runner configs are tooling: they share the workspace's vitest.shared.ts.
    files: ['**/vitest.config.ts'],
    rules: { '@nx/enforce-module-boundaries': 'off' },
  },
  {
    // Config is read once, in the app's main.ts, through loadConfig (@plt/config).
    files: ['apps/**/*.ts', 'libs/**/*.ts'],
    ignores: ['apps/*/src/main.ts', 'libs/plt/testing/**', '**/test/**', '**/*.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Read config through @plt/config (APP_CONFIG), not process.env.',
        },
      ],
    },
  },
  prettier,
);
