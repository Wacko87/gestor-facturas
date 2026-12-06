import { getDb } from './db';
import { ExtractedInvoiceData } from './ai';

export function initOcrCacheTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS ocr_cache (
      file_hash TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ocr_cache_hash ON ocr_cache(file_hash);
  `);
}

export function getCachedOcr(fileHash: string): ExtractedInvoiceData | null {
  try {
    initOcrCacheTable();
    const db = getDb();
    const row = db.prepare('SELECT data_json FROM ocr_cache WHERE file_hash = ?').get(fileHash) as { data_json: string } | undefined;
    if (!row || !row.data_json) return null;
    return JSON.parse(row.data_json);
  } catch (err) {
    console.warn('Aviso: no se pudo recuperar del caché OCR:', err);
    return null;
  }
}

export function saveCachedOcr(fileHash: string, data: ExtractedInvoiceData): void {
  try {
    initOcrCacheTable();
    const db = getDb();
    db.prepare('INSERT OR REPLACE INTO ocr_cache (file_hash, data_json) VALUES (?, ?)').run(
      fileHash,
      JSON.stringify(data)
    );
  } catch (err) {
    console.warn('Aviso: no se pudo guardar en caché OCR:', err);
  }
}
