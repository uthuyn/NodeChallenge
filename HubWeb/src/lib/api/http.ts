/**
 * The one fetch the generated client uses (orval mutator). The API answers errors as `application/problem+json`
 * with a stable `code` (HubCore docs/architecture/errors.md); they are thrown as ApiError so screens can switch on
 * the code instead of the HTTP status.
 */
export interface Problem {
  code: string;
  message: string;
  params: Record<string, unknown>;
  details?: Array<{ field: string; rule: string; message: string }>;
  traceId: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem,
  ) {
    super(problem.message);
    this.name = 'ApiError';
  }

  get code(): string {
    return this.problem.code;
  }
}

const isProblem = (body: unknown): body is Problem =>
  typeof body === 'object' && body !== null && typeof (body as Problem).code === 'string';

/** orval types every hook's error with this (its convention for a custom fetcher). */
export type ErrorType<_E> = ApiError;

export async function http<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    // Relative in the browser (same origin, Vite proxy); made absolute for runtimes without a base URL (tests).
    response = await fetch(new URL(url, globalThis.location?.href ?? 'http://localhost'), init);
  } catch {
    throw new ApiError(0, {
      code: 'web.network_error',
      message: 'The server could not be reached. Check your connection and try again.',
      params: {},
      traceId: '',
    });
  }
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : undefined;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      isProblem(body)
        ? body
        : {
            code: 'core.unexpected_error',
            message: response.statusText,
            params: {},
            traceId: response.headers.get('x-request-id') ?? '',
          },
    );
  }
  return body as T;
}
