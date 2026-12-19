/**
 * Port for a shared counter store of the rate limits (D-39). When an app binds it (Redis, `@int/redis`), every
 * instance counts in the same place, so a client gets the limit once, not once per instance. Apps always bind it
 * (`InProcessRateLimitBackend` without Redis): an unbound provider looked up with `app.get` ends the process under
 * NestFactory, so it is never optional.
 */
export abstract class RateLimitBackend {
  /** An ioredis client, as `@fastify/rate-limit` expects it; typed loosely so the platform needs no Redis types. */
  abstract readonly client: unknown;
}

/** Default: no shared store, each process counts on its own. */
export class InProcessRateLimitBackend extends RateLimitBackend {
  readonly client = undefined;
}

export const inProcessRateLimitBackendProvider = {
  provide: RateLimitBackend,
  useValue: new InProcessRateLimitBackend(),
};
