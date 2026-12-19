import type { ErrorDetail } from './domain-error.js';

/** The parts of a Standard Schema issue we read; Zod 4 issues also carry `code`, `origin`, `keys`, `format`. */
interface IssueLike {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
  readonly code?: string;
  readonly origin?: string;
  readonly keys?: readonly string[];
  readonly input?: unknown;
}

const fieldOf = (path: IssueLike['path'], prefix?: string): string => {
  const parts = (path ?? []).map((p) => String(typeof p === 'object' && p !== null ? p.key : p));
  return [prefix, ...parts].filter(Boolean).join('.') || '(root)';
};

/** Maps schema issues to `details[]` with the rule names of docs/architecture/errors.md §5. */
export function issuesToDetails(issues: readonly IssueLike[], prefix?: string): ErrorDetail[] {
  return issues.flatMap((issue): ErrorDetail[] => {
    const field = fieldOf(issue.path, prefix);
    const isText = issue.origin === 'string';
    switch (issue.code) {
      case 'unrecognized_keys':
        return (issue.keys ?? []).map((key) => ({
          field: [field === '(root)' ? undefined : field, key].filter(Boolean).join('.'),
          rule: 'unknown_field',
          message: `${key} is not a known field`,
        }));
      case 'invalid_type':
        return [
          { field, rule: /received undefined/.test(issue.message) ? 'required' : 'type', message: issue.message },
        ];
      case 'too_small':
        return [{ field, rule: isText ? 'min_length' : 'min', message: issue.message }];
      case 'too_big':
        return [{ field, rule: isText ? 'max_length' : 'max', message: issue.message }];
      case 'invalid_format':
        return [{ field, rule: 'format', message: issue.message }];
      case 'invalid_value':
        return [{ field, rule: 'enum', message: issue.message }];
      default:
        return [{ field, rule: 'invalid', message: issue.message }];
    }
  });
}
