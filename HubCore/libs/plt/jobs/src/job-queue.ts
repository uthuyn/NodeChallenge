import { Metrics } from '@plt/metrics';
import { Logger, type OnModuleDestroy } from '@nestjs/common';

export interface Job<P = unknown> {
  /** Stable id chosen by the producer (e.g. the event id), so a consumer can de-duplicate. */
  id: string;
  name: string;
  payload: P;
  /** 1 on the first run. */
  attempt: number;
}

export type JobHandler<P = unknown> = (job: Job<P>) => Promise<void>;

export interface ProcessOptions {
  /** Runs before the job goes to the dead-letter queue (default 3). */
  maxAttempts?: number;
  /** Jobs of this name handled at the same time (default 1). */
  concurrency?: number;
}

export const DEFAULT_MAX_ATTEMPTS = 3;

/**
 * Port for background jobs (ADR-0009): at-least-once, retried with backoff, dead-lettered after the last attempt.
 * Handlers must be idempotent (use `job.id`).
 */
export abstract class JobQueue {
  abstract enqueue<P>(name: string, payload: P, options: { jobId: string }): Promise<void>;
  abstract process<P>(name: string, handler: JobHandler<P>, options?: ProcessOptions): Promise<void>;
  abstract readonly kind: string;
  /** Throws when the backing service cannot be reached (`/ready`). The in-memory adapter is always reachable. */
  async ping(): Promise<void> {}
  /**
   * Called on every failed attempt (`final` = dead-lettered). The provider wires it to the
   * `plt_jobs_failed_total` counter; adapters only call it.
   */
  onJobFailed: (job: string, final: boolean) => void = () => undefined;
}

interface Pending {
  job: Job;
  notBefore: number;
}

/**
 * Default adapter when RABBITMQ_URL is not set: runs jobs in this process. Jobs enqueued before a handler is
 * registered wait for it. Not durable: jobs are lost if the process stops (the outbox still holds the events).
 */
// Built with a factory (inMemoryJobQueue below), not by Nest's injector: the constructor takes a plain number.
export class InMemoryJobQueue extends JobQueue implements OnModuleDestroy {
  readonly kind = 'in-memory';
  private readonly logger = new Logger('JobQueue');
  private readonly queues = new Map<string, Pending[]>();
  private readonly handlers = new Map<string, { handler: JobHandler; options: Required<ProcessOptions> }>();
  private readonly active = new Map<string, number>();
  private readonly timers = new Set<NodeJS.Timeout>();
  /** Jobs that ran out of attempts (inspected in tests; logged as errors). */
  readonly deadLetters: Array<Job & { error: string }> = [];
  private stopped = false;

  /** @param backoffBaseMs retry delay base; tests pass a small value. */
  constructor(private readonly backoffBaseMs = 1_000) {
    super();
  }

  async enqueue<P>(name: string, payload: P, options: { jobId: string }): Promise<void> {
    this.push(name, { job: { id: options.jobId, name, payload, attempt: 1 }, notBefore: 0 });
  }

  async process<P>(name: string, handler: JobHandler<P>, options: ProcessOptions = {}): Promise<void> {
    this.handlers.set(name, {
      handler: handler as JobHandler,
      options: { maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, concurrency: options.concurrency ?? 1 },
    });
    this.pump(name);
  }

  /** Resolves when no job is queued, waiting or running (tests). */
  async idle(): Promise<void> {
    while ([...this.queues.values()].some((q) => q.length > 0) || [...this.active.values()].some((n) => n > 0)) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  onModuleDestroy(): void {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
  }

  private push(name: string, pending: Pending): void {
    const queue = this.queues.get(name) ?? [];
    queue.push(pending);
    this.queues.set(name, queue);
    this.pump(name);
  }

  private pump(name: string): void {
    const registered = this.handlers.get(name);
    const queue = this.queues.get(name);
    if (!registered || !queue || this.stopped) return;
    while ((this.active.get(name) ?? 0) < registered.options.concurrency) {
      const now = Date.now();
      const index = queue.findIndex((p) => p.notBefore <= now);
      if (index < 0) {
        const next = Math.min(...queue.map((p) => p.notBefore));
        if (Number.isFinite(next)) this.later(() => this.pump(name), next - now);
        return;
      }
      const [{ job }] = queue.splice(index, 1) as [Pending];
      this.active.set(name, (this.active.get(name) ?? 0) + 1);
      void this.run(job, registered).finally(() => {
        this.active.set(name, (this.active.get(name) ?? 1) - 1);
        this.pump(name);
      });
    }
  }

  private async run(job: Job, registered: { handler: JobHandler; options: Required<ProcessOptions> }): Promise<void> {
    try {
      await registered.handler(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (job.attempt >= registered.options.maxAttempts) {
        this.deadLetters.push({ ...job, error: message });
        this.onJobFailed(job.name, true);
        this.logger.error({ jobId: job.id, job: job.name, attempt: job.attempt, error: message }, 'job dead-lettered');
        return;
      }
      this.onJobFailed(job.name, false);
      const delay = this.backoffBaseMs * 2 ** (job.attempt - 1);
      this.logger.warn(
        { jobId: job.id, job: job.name, attempt: job.attempt, retryInMs: delay },
        'job failed; retrying',
      );
      this.queues.get(job.name)!.push({ job: { ...job, attempt: job.attempt + 1 }, notBefore: Date.now() + delay });
    }
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(
      () => {
        this.timers.delete(t);
        fn();
      },
      Math.max(0, ms),
    );
    this.timers.add(t);
  }
}

/**
 * Counts failed job attempts in `plt_jobs_failed_total{job,final}` when the app has a metrics registry. Used by every
 * JobQueue provider, so the in-memory and RabbitMQ queues report the same metric.
 */
export function withJobMetrics<Q extends JobQueue>(queue: Q, metrics: Metrics | undefined): Q {
  if (!metrics) return queue;
  const failed = metrics.counter('plt_jobs_failed_total', 'Failed job attempts; final=true means dead-lettered', [
    'job',
    'final',
  ]);
  queue.onJobFailed = (job, final) => failed.inc({ job, final: String(final) });
  return queue;
}

/** Binds JobQueue to the in-memory adapter (the default when RabbitMQ is not configured). */
export const inMemoryJobQueueProvider = {
  provide: JobQueue,
  useFactory: (metrics?: Metrics) => withJobMetrics(new InMemoryJobQueue(), metrics),
  inject: [{ token: Metrics, optional: true }],
};
