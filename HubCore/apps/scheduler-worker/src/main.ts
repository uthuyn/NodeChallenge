import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadConfig, runsBackgroundWork } from '@plt/config';
import { AppLogger } from '@plt/logging';
import { WorkerModule } from './worker.module.js';

// The only place that reads process.env (see @plt/config).
const config = loadConfig(process.env, 'worker');
const logger = new Logger('scheduler-worker');

if (!runsBackgroundWork(config)) {
  // D-27: without Kafka the API process runs the relay, handlers and jobs (the in-memory bus is per process).
  logger.log('No KAFKA_BROKERS: background work runs in scheduler-api. Nothing to do here; exiting.');
  process.exit(0);
}

const app = await NestFactory.createApplicationContext(WorkerModule.register(config), { bufferLogs: true });
app.useLogger(app.get(AppLogger));
app.enableShutdownHooks();
app.get(AppLogger).log('scheduler-worker started (outbox relay, event handlers, job consumers)');
