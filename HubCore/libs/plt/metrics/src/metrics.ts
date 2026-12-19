import { Global, Injectable, Module } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

type Labels<L extends string> = Partial<Record<L, string | number>>;

/** A counter as the rest of the code sees it: no prom-client types leak out. */
export interface CounterMetric<L extends string = string> {
  inc(labels?: Labels<L>, value?: number): void;
}
export interface HistogramMetric<L extends string = string> {
  observe(labels: Labels<L>, value: number): void;
}

/**
 * The process's Prometheus registry (system design §10), scraped at `/metrics`. Metrics are created on first use and
 * reused by name, so a module can ask for its counters in its constructor. One registry per Nest app, so tests that
 * build several apps do not share counts.
 */
@Injectable()
export class Metrics {
  readonly registry = new Registry();

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  counter<L extends string>(name: string, help: string, labelNames: readonly L[] = []): CounterMetric<L> {
    const existing = this.registry.getSingleMetric(name);
    if (existing) return existing as Counter<L>;
    return new Counter({ name, help, labelNames, registers: [this.registry] });
  }

  histogram<L extends string>(
    name: string,
    help: string,
    labelNames: readonly L[],
    buckets?: number[],
  ): HistogramMetric<L> {
    const existing = this.registry.getSingleMetric(name);
    if (existing) return existing as Histogram<L>;
    return new Histogram({ name, help, labelNames, registers: [this.registry], ...(buckets ? { buckets } : {}) });
  }

  /** A gauge whose value is read when Prometheus scrapes (e.g. a count from the database). */
  gauge(name: string, help: string, read: () => Promise<number> | number): void {
    if (this.registry.getSingleMetric(name)) return;
    new Gauge({
      name,
      help,
      registers: [this.registry],
      async collect() {
        this.set(await read());
      },
    });
  }

  /** Prometheus text format. */
  async scrape(): Promise<{ contentType: string; body: string }> {
    return { contentType: this.registry.contentType, body: await this.registry.metrics() };
  }

  /** Current value of a counter or gauge with these labels (tests and health output). */
  async value(name: string, labels: Record<string, string> = {}): Promise<number> {
    const metric = this.registry.getSingleMetric(name);
    if (!metric) return 0;
    const { values } = await metric.get();
    const match = values.find((v) => Object.entries(labels).every(([k, want]) => String(v.labels[k]) === want));
    return match?.value ?? 0;
  }
}

@Global()
@Module({ providers: [Metrics], exports: [Metrics] })
export class MetricsModule {}
