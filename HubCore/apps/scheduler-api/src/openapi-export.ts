/**
 * `pnpm openapi:export`: writes the OpenAPI document to `openapi/openapi.json` (ADR-0011). HubWeb generates its
 * client from that file; a test fails when it is out of date. Needs no database: Prisma connects on first query.
 */
import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { OpenAPIObject } from '@nestjs/swagger';
import { loadConfig } from '@plt/config';
import { buildOpenApiDocument, createFastifyAdapter } from '@plt/http';
import { AppModule } from './app.module.js';

export const OPENAPI_FILE = fileURLToPath(new URL('../../../openapi/openapi.json', import.meta.url));

export async function exportOpenApi(): Promise<OpenAPIObject> {
  const config = loadConfig(
    {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      BACKGROUND_WORK: 'off',
      // Never connected: building the document runs no query.
      DATABASE_URL: 'postgresql://openapi-export@127.0.0.1:1/none',
    },
    'api',
  );
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(config), createFastifyAdapter(), {
    logger: false,
  });
  try {
    // Through JSON, so the result is exactly what the file holds (no undefined properties).
    return JSON.parse(JSON.stringify(buildOpenApiDocument(app))) as OpenAPIObject;
  } finally {
    await app.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const document = await exportOpenApi();
  await writeFile(OPENAPI_FILE, `${JSON.stringify(document, null, 2)}\n`);
  console.log(`wrote ${Object.keys(document.paths).length} paths to openapi/openapi.json`);
}
