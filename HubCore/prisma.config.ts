import { defineConfig } from 'prisma/config';

// Prisma 7 does not read .env by itself; load it when present (CI and containers set real variables).
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file
}

export default defineConfig({
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node --import @swc-node/register/esm-register prisma/seed.ts',
  },
  datasource: {
    // Optional here so `prisma generate` works without a database; migrate commands need it.
    url: process.env.DATABASE_URL,
  },
});
