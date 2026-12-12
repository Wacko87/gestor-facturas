/**
 * Public surface of the SQLite persistence layer.
 *
 * `src/lib/db.ts` re-exports everything from here, so existing callers keep
 * importing `@/lib/db` unchanged. Import from this barrel in new code.
 */
export * from './connection';
export * from './schema';
export * from './invoices';
export * from './analytics';
export * from './config';
export * from './maintenance';
