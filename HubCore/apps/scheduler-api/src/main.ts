import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadConfig } from '@plt/config';
import { configureHttpApp, createFastifyAdapter } from '@plt/http';
import { AppLogger } from '@plt/logging';
import { AppModule } from './app.module.js';

// The only place that reads process.env (see @plt/config).
const config = loadConfig(process.env, 'api');

const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(config), createFastifyAdapter(config), {
  bufferLogs: true,
});
app.useLogger(app.get(AppLogger));
await configureHttpApp(app);
app.enableShutdownHooks();
await app.listen({ host: config.host, port: config.port });
app
  .get(AppLogger)
  .log(
    `scheduler-api listening on http://${config.host}:${config.port}${config.apiDocsEnabled ? ' (API docs at /docs)' : ''}`,
    'Bootstrap',
  );
