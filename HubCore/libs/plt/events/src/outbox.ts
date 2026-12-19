import type { Prisma } from '@plt/db';
import type { EventEnvelope } from './event.js';

/** The part of a Prisma transaction client the outbox writer needs. */
export type OutboxTx = Pick<Prisma.TransactionClient, 'pltOutbox'>;

/**
 * Writes events to the outbox inside the caller's transaction, so an event exists if and only if the change it
 * describes committed (BR-SCH-15). Publishing is the relay's job (step 6).
 */
export async function writeOutbox(tx: OutboxTx, events: EventEnvelope[], traceId?: string): Promise<void> {
  if (events.length === 0) return;
  await tx.pltOutbox.createMany({
    data: events.map((e) => ({
      id: e.eventId,
      type: e.type,
      typeVersion: e.version,
      aggregateId: e.aggregateId,
      partitionKey: e.partitionKey,
      payload: { eventId: e.eventId, type: e.type, version: e.version, occurredAt: e.occurredAt, ...e.payload },
      traceId: traceId ?? null,
    })),
  });
}
