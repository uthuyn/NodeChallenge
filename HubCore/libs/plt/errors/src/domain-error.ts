/** Params of an error: ids and values only, never personal data (docs/architecture/errors.md rule 5). */
export type ErrorParams = Record<string, unknown>;

/** One field problem of a `core.invalid_input` error. */
export interface ErrorDetail {
  field: string;
  rule: string;
  message: string;
}

/**
 * Every expected failure is a DomainError with a catalog code. The HTTP status and the message come from the
 * catalog, so a code always maps to the same status. Throw it from domain code; the HTTP filter renders it.
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    readonly params: ErrorParams = {},
    readonly details?: ErrorDetail[],
  ) {
    super(code);
    this.name = 'DomainError';
  }
}

/** `core.not_found`: `resource` is a lower-case noun (`dealership`, `appointment`). */
export class NotFoundError extends DomainError {
  constructor(resource: string, id: string) {
    super('core.not_found', { resource, id });
  }
}

/** `core.invalid_input` with field details. */
export class InvalidInputError extends DomainError {
  constructor(details: ErrorDetail[]) {
    super('core.invalid_input', {}, details);
  }
}
