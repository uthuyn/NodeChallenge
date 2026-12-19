/**
 * Route strings for the API's command style (docs/architecture/conventions.md §5):
 *   POST /v1/sch/appointments:preview        → commandPath('appointments', 'preview')
 *   POST /v1/sch/appointments/{id}:cancel    → itemCommandPath('appointments', 'cancel')
 *
 * Fastify's router reads `:` as the start of a parameter. `::` is a literal colon, and a parameter in front of a
 * command must stop at the colon (`:id(^[^:]+)`); a plain `:id::cancel` would become one parameter named
 * `id::cancel` (spike S-1, decisions.md). Build these paths here, never by hand.
 */
const SEGMENT = /^[a-z][a-z0-9-]*$/;

function check(kind: string, value: string): string {
  if (!SEGMENT.test(value)) throw new Error(`Invalid ${kind} "${value}": use lower-case kebab-case.`);
  return value;
}

/** `appointments` + `preview` → `appointments::preview` (served as `/appointments:preview`). */
export function commandPath(resource: string, verb: string): string {
  return `${check('resource', resource)}::${check('verb', verb)}`;
}

/** `appointments` → `appointments/:id`. */
export function itemPath(resource: string, param = 'id'): string {
  return `${check('resource', resource)}/:${param}`;
}

/** `appointments` + `cancel` → `appointments/:id(^[^:]+)::cancel` (served as `/appointments/{id}:cancel`). */
export function itemCommandPath(resource: string, verb: string, param = 'id'): string {
  return `${check('resource', resource)}/:${param}(^[^:]+)::${check('verb', verb)}`;
}
