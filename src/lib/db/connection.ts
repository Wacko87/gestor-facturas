import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { initSchema } from './schema';

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), 'facturas.sqlite');

let dbInstance: Database.Database | null = null;
let testMode = false;

/**
 * Opens a SQLite connection, applies the production hardening pragmas for
 * on-disk databases and runs the schema exactly once for this connection.
 *
 * `:memory:` (and any explicit in-memory URI) is supported for tests: pragmas
 * that only make sense for file databases are skipped so nothing touches disk.
 */
export function openDatabase(filePath: string): Database.Database {
  const isMemory = filePath === ':memory:' || filePath.startsWith('file::memory:');

  if (!isMemory) {
    const dbDir = path.dirname(filePath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
  }

  const db = new Database(filePath);

  if (!isMemory) {
    // Hardening de concurrencia y rendimiento para SQLite WAL
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 10000'); // Espera hasta 10s ante bloqueos concurrentes (elimina SQLITE_BUSY instantáneo)
    db.pragma('synchronous = NORMAL'); // Balance óptimo entre velocidad SSD NVMe y durabilidad ACID
    db.pragma('cache_size = -64000'); // 64 MB de caché en RAM para acelerar búsquedas y analítica
    db.pragma('wal_autocheckpoint = 1000'); // Checkpoint periódico automático
  }

  initSchema(db);
  return db;
}

/**
 * Pure connection seam: returns the shared connection, opening it lazily.
 * Deliberately free of side effects beyond schema creation — data healing and
 * background job recovery live in `runStartupMaintenance()` (maintenance.ts).
 */
export function getDb(): Database.Database {
  if (!dbInstance) {
    dbInstance = openDatabase(DB_PATH);
  }
  return dbInstance;
}

/**
 * Injects a database (typically `new Database(':memory:')`) so tests never
 * touch `facturas.sqlite` or `uploads/`. Passing `null` restores the lazy
 * on-disk connection.
 */
export function setDbForTesting(db: Database.Database | null): void {
  dbInstance = db;
  testMode = db !== null;
  if (db) {
    initSchema(db);
  }
}

/** True while a database has been injected through `setDbForTesting()`. */
export function isUsingTestingDb(): boolean {
  return testMode;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    testMode = false;
  }
}
