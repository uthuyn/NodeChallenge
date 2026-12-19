export { LoggingModule, loggerOptions, REDACTED_PATHS } from './logging.js';
// Re-exported so apps and libs depend on @plt/logging only.
export { Logger as AppLogger, PinoLogger } from 'nestjs-pino';
