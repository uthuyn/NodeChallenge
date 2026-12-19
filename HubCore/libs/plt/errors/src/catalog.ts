/**
 * Error catalog: code → HTTP status and message template. `core.*` codes are defined here; each module registers
 * its own codes with defineErrors() (docs/architecture/errors.md). A code has exactly one status.
 */
export interface CatalogEntry {
  status: number;
  /** Template with {param} placeholders, filled from the error's params. */
  message: string;
}

const catalog = new Map<string, CatalogEntry>();

const CODE = /^[a-z]{3,4}\.[a-z][a-z0-9_]*$/;

/** Registers the codes of one area (`core` or a module prefix). Codes must start with `<area>.`. */
export function defineErrors<const T extends Record<string, CatalogEntry>>(area: string, entries: T): T {
  for (const [code, entry] of Object.entries(entries)) {
    if (!CODE.test(code) || !code.startsWith(`${area}.`)) {
      throw new Error(`Error code "${code}" must look like "${area}.<reason>" (snake_case)`);
    }
    const existing = catalog.get(code);
    if (existing && (existing.status !== entry.status || existing.message !== entry.message)) {
      throw new Error(`Error code "${code}" is already defined differently`);
    }
    catalog.set(code, entry);
  }
  return entries;
}

export function catalogEntry(code: string): CatalogEntry | undefined {
  return catalog.get(code);
}

/** All registered codes (used by the catalog ↔ docs test). */
export function catalogCodes(): string[] {
  return [...catalog.keys()].sort();
}

export function renderMessage(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined || value === null ? match : String(value);
  });
}

export const CORE_ERRORS = defineErrors('core', {
  'core.invalid_input': { status: 400, message: 'The request is invalid. Check the highlighted fields.' },
  'core.unreadable_request': { status: 400, message: 'The request body could not be read.' },
  'core.not_found': { status: 404, message: '{resource} was not found.' },
  'core.status_change_not_allowed': { status: 409, message: 'Cannot change {resource} from {from} to {to}.' },
  'core.idempotency_key_reused': {
    status: 409,
    message: 'This idempotency key was already used with a different request.',
  },
  'core.idempotency_request_in_progress': {
    status: 409,
    message: 'The same request is still being processed. Try again in {retryAfter} seconds.',
  },
  'core.rate_limited': {
    status: 429,
    message: 'Too many requests. Try again in {retryAfter} seconds.',
  },
  'core.value_not_allowed': { status: 422, message: 'The value of {field} is not allowed here.' },
  'core.unexpected_error': {
    status: 500,
    message: 'An unexpected error occurred. Quote reference {traceId} to support.',
  },
  'core.service_unavailable': { status: 503, message: 'The service is temporarily unavailable.' },
});
