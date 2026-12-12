/**
 * Backwards-compatible facade.
 *
 * The SQLite persistence layer lives in `src/lib/db/` and is re-exported here
 * verbatim so the 23 existing `@/lib/db` callers need no changes.
 */
export * from './db/index';
