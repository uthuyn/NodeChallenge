import { v7 as uuidv7 } from 'uuid';

/**
 * A domain event as stored in the outbox and published on the EventBus (docs/architecture/conventions.md §6):
 * `<prefix>.<entity>.<action>`, a version, ids-only payload.
 */
export interface EventEnvelope<P extends object = object> {
  eventId: string;
  type: string;
  version: number;
  occurredAt: string;
  /** Id of the changed entity (outbox row's aggregate_id). */
  aggregateId: string;
  /** Ordering key: events with the same key are published in order (Kafka partition key). */
  partitionKey: string;
  payload: P;
}

const EVENT_TYPE = /^[a-z]{3}\.[a-z][a-z_]*\.[a-z][a-z_]*$/;

/** Creates an envelope with a new UUIDv7 event id. */
export function newEvent<P extends object>(
  type: string,
  version: number,
  fields: { aggregateId: string; partitionKey: string; occurredAt: Date; payload: P },
): EventEnvelope<P> {
  if (!EVENT_TYPE.test(type)) throw new Error(`event type ${type} must be <prefix>.<entity>.<action>`);
  return {
    eventId: uuidv7(),
    type,
    version,
    occurredAt: fields.occurredAt.toISOString(),
    aggregateId: fields.aggregateId,
    partitionKey: fields.partitionKey,
    payload: fields.payload,
  };
}
