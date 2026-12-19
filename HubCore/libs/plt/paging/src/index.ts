// Keyset paging (docs/architecture/conventions.md): opaque cursors and the `{ items, page }` shape. Not HTTP-specific,
// so domain services may use it.
export { pageQueryShape, pageOf, encodeCursor, decodeCursor, toPage, idCursor, type Page } from './paging.js';
