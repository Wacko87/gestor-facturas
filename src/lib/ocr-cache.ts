/**
 * Backwards-compatible facade.
 *
 * The OCR cache table is owned by `src/lib/db/schema.ts` and its accessors live
 * in `src/lib/db/config.ts`; this module only preserves the old import path.
 */
export { initOcrCacheTable, getCachedOcr, saveCachedOcr } from './db/config';
