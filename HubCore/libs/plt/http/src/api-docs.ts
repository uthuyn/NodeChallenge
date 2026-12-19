import { applyDecorators, type INestApplication } from '@nestjs/common';
import { ApiResponse, DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { catalogEntry } from '@plt/errors';
import { apiReference } from '@scalar/nestjs-api-reference';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

export const API_TITLE = 'HubCore: Unified Service Scheduler API';
export const API_VERSION = '1.0.0';

/** The problem+json body of every error (docs/architecture/errors.md §2). */
export const ProblemSchema = z
  .object({
    code: z.string().meta({ description: 'Stable error code, `core.<reason>` or `<prefix>.<reason>`' }),
    message: z.string().meta({ description: 'Human-readable message (English)' }),
    params: z.record(z.string(), z.unknown()).meta({ description: 'Values the message was built from' }),
    details: z
      .array(z.object({ field: z.string(), rule: z.string(), message: z.string() }))
      .optional()
      .meta({ description: 'Per-field problems of `core.invalid_input`' }),
    traceId: z.string().meta({ description: 'Request id (`X-Request-Id`); quote it to support' }),
  })
  .meta({ id: 'Problem' });

interface OkOptions {
  status?: number;
  description?: string;
  /** OpenAPI requires a schema on every header object. */
  headers?: Record<string, { description: string; schema: Record<string, unknown> }>;
}

/** Documents the success response with its Zod schema (one source of truth for validation, types and docs). */
export const ApiOk = (schema: z.ZodType, options: OkOptions = {}): MethodDecorator =>
  ApiResponse({
    status: options.status ?? 200,
    description: options.description ?? 'OK',
    standardSchema: schema,
    ...(options.headers ? { headers: options.headers } : {}),
  }) as MethodDecorator;

/**
 * Documents the error codes an endpoint can return, grouped by HTTP status, each with an example body. Status and
 * message come from the error catalog, so an unknown code fails at start-up instead of producing wrong docs.
 * 500 and 503 are added to every operation by the document builder.
 */
export function ApiErrors(...codes: string[]): MethodDecorator {
  const byStatus = new Map<number, string[]>();
  for (const code of codes) {
    const entry = catalogEntry(code);
    if (!entry) throw new Error(`ApiErrors: unknown error code "${code}" (not in the catalog)`);
    byStatus.set(entry.status, [...(byStatus.get(entry.status) ?? []), code]);
  }
  return applyDecorators(
    ...[...byStatus].map(([status, list]) =>
      ApiResponse({
        status,
        description: list.map((c) => `\`${c}\``).join(', '),
        content: {
          'application/problem+json': {
            schema: { $ref: '#/components/schemas/Problem' },
            examples: Object.fromEntries(list.map((c) => [c, { value: exampleProblem(c) }])),
          },
        },
      }),
    ),
  ) as MethodDecorator;
}

const exampleProblem = (code: string) => ({
  code,
  message: catalogEntry(code)?.message ?? code,
  params: {},
  traceId: '01a28c5c-5c2b-7168-a9b6-0f44c58f91fa',
});

/**
 * Builds the OpenAPI document from the controllers and their Zod schemas (ADR-0011). Deterministic, so the exported
 * file only changes when the API does.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(API_TITLE)
    .setVersion(API_VERSION)
    .setDescription(
      'Books a service appointment so that a service bay and a qualified technician are both free for the whole ' +
        'duration. Flow: `POST /v1/sch/appointments:preview` (dry run) → `POST /v1/sch/appointments` with an ' +
        '`Idempotency-Key` (confirm). Master data is read-only under `/v1/dlr`, `/v1/wks`, `/v1/cat`, `/v1/cus`. ' +
        'Errors are `application/problem+json` with a stable `code`.',
    )
    .addTag('Scheduling (sch)', 'Preview, confirm, read and cancel appointments')
    .addTag('Dealerships (dlr)')
    .addTag('Workshop (wks)', 'Technicians and service bays')
    .addTag('Catalog (cat)', 'Service types')
    .addTag('Customers (cus)', 'Customers and their vehicles (no full VINs in lists)')
    .addTag('Operations', 'Health and readiness probes')
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) => `${controller.replace(/Controller$/, '')}_${method}`,
    autoTagControllers: false,
  });
  // A schema with an id converts to a self-reference into a local `definitions` block; components need the body.
  const converted = z.toJSONSchema(ProblemSchema, { target: 'openapi-3.0' }) as Record<string, unknown> & {
    definitions?: Record<string, Record<string, unknown>>;
  };
  const problem = { ...(converted.definitions?.Problem ?? converted) };
  delete problem.$schema;
  delete problem.id;
  delete problem.definitions;
  delete problem.$ref;
  document.components = { ...document.components, schemas: { ...document.components?.schemas, Problem: problem } };
  for (const operations of Object.values(document.paths)) {
    for (const operation of Object.values(operations) as Array<{ responses?: Record<string, unknown> }>) {
      if (!operation?.responses) continue;
      for (const code of ['core.unexpected_error', 'core.service_unavailable']) {
        const status = String(catalogEntry(code)!.status);
        operation.responses[status] ??= {
          description: `\`${code}\``,
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/Problem' },
              examples: { [code]: { value: exampleProblem(code) } },
            },
          },
        };
      }
    }
  }
  return document;
}

/**
 * Scalar API reference at `/docs` and the raw document at `/openapi.json` (ADR-0011). The document is built on the
 * first request, after every module has registered its routes.
 */
export function registerApiDocs(app: INestApplication, csp: string): void {
  let document: OpenAPIObject | undefined;
  const fastify = app.getHttpAdapter().getInstance() as FastifyInstance;
  const getDocument = () => (document ??= buildOpenApiDocument(app));
  fastify.get('/openapi.json', async () => getDocument());
  const render = apiReference({
    withFastify: true,
    url: '/openapi.json',
    pageTitle: API_TITLE,
    metaData: { title: API_TITLE },
  }) as (req: unknown, res: unknown) => void;
  fastify.get('/docs', async (request, reply) => {
    // Scalar writes the raw response, so Fastify's onSend hooks do not run: set the headers here.
    reply.hijack();
    reply.raw.setHeader('content-security-policy', csp);
    reply.raw.setHeader('x-content-type-options', 'nosniff');
    reply.raw.setHeader('x-request-id', String(request.id));
    render(request, reply.raw);
  });
}
