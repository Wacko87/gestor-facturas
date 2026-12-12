import type Database from 'better-sqlite3';

/**
 * Single owner of every `CREATE TABLE` / index / FTS5 definition.
 * `initSchema()` runs once per database instance (tracked in a WeakSet), so it
 * is safe to call defensively from `getDb()` and `setDbForTesting()`.
 */
const initializedDatabases = new WeakSet<Database.Database>();

export const CORE_SCHEMA_DDL = `
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT CHECK(tipo IN ('emitida', 'recibida')) NOT NULL,
      numero_factura TEXT NOT NULL,
      fecha TEXT NOT NULL,
      fecha_vencimiento TEXT,
      trimestre INTEGER NOT NULL,
      ano INTEGER NOT NULL,
      emisor_nombre TEXT NOT NULL,
      emisor_cif TEXT NOT NULL,
      receptor_nombre TEXT,
      receptor_cif TEXT,
      concepto TEXT,
      categoria TEXT DEFAULT 'General',
      base_imponible REAL NOT NULL DEFAULT 0,
      tipo_iva REAL NOT NULL DEFAULT 21,
      cuota_iva REAL NOT NULL DEFAULT 0,
      tipo_irpf REAL NOT NULL DEFAULT 0,
      cuota_irpf REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      metodo_pago TEXT DEFAULT 'Transferencia',
      estado_pago TEXT CHECK(estado_pago IN ('pagada', 'pendiente')) DEFAULT 'pendiente',
      informada_asesoria INTEGER DEFAULT 0,
      fecha_informada TEXT,
      deducibilidad TEXT DEFAULT 'total',
      motivo_deducibilidad TEXT,
      hash_duplicado TEXT,
      archivo_nombre_original TEXT,
      archivo_ruta TEXT,
      archivo_mime TEXT,
      ocr_raw TEXT,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      descripcion TEXT NOT NULL,
      cantidad REAL DEFAULT 1,
      precio_unitario REAL DEFAULT 0,
      total_linea REAL DEFAULT 0,
      tipo_iva REAL DEFAULT 21,
      FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_invoices_fecha ON invoices(fecha);
    CREATE INDEX IF NOT EXISTS idx_invoices_ano_trim ON invoices(ano, trimestre);
    CREATE INDEX IF NOT EXISTS idx_invoices_cif_num ON invoices(emisor_cif, numero_factura);
    CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_invoice_items_desc ON invoice_items(descripcion);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS portal_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      nombre_gestor TEXT,
      ano INTEGER NOT NULL,
      trimestre INTEGER NOT NULL,
      pin_code TEXT,
      fecha_expiracion TEXT,
      activo INTEGER DEFAULT 1,
      visitas INTEGER DEFAULT 0,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_portal_tokens_token ON portal_tokens(token);

    CREATE TABLE IF NOT EXISTS processed_inbox_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder TEXT NOT NULL,
      uid INTEGER NOT NULL,
      message_id TEXT,
      subject TEXT,
      status TEXT DEFAULT 'imported',
      invoices_count INTEGER DEFAULT 0,
      processed_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(folder, uid)
    );
    CREATE INDEX IF NOT EXISTS idx_processed_inbox ON processed_inbox_emails(folder, uid);

    CREATE TABLE IF NOT EXISTS ocr_cache (
      file_hash TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ocr_cache_hash ON ocr_cache(file_hash);

    CREATE TABLE IF NOT EXISTS background_jobs (
      id TEXT PRIMARY KEY,
      tipo TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pending',
      prioridad INTEGER DEFAULT 0,
      payload_json TEXT NOT NULL,
      resultado_json TEXT,
      progreso_actual INTEGER DEFAULT 0,
      progreso_total INTEGER DEFAULT 0,
      paso_actual TEXT,
      error_mensaje TEXT,
      intentos INTEGER DEFAULT 0,
      max_intentos INTEGER DEFAULT 3,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP,
      iniciado_en TEXT,
      finalizado_en TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_background_jobs_queue ON background_jobs(estado, prioridad DESC, creado_en ASC);
`;

function createCoreTables(db: Database.Database): void {
  db.exec(CORE_SCHEMA_DDL);
}

function createFullTextSearch(db: Database.Database): void {
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS invoices_fts USING fts5(
        invoice_id UNINDEXED,
        emisor,
        receptor,
        numero,
        concepto,
        items,
        ocr_content,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `);

    // Initial populate of FTS5 table if not already populated
    const ftsCheck = db.prepare('SELECT count(*) as c FROM invoices_fts').get() as { c: number } | undefined;
    const invCheck = db.prepare('SELECT count(*) as c FROM invoices').get() as { c: number } | undefined;
    if (ftsCheck && invCheck && ftsCheck.c < invCheck.c) {
      db.exec(`
        INSERT OR REPLACE INTO invoices_fts (invoice_id, emisor, receptor, numero, concepto, items, ocr_content)
        SELECT
          inv.id,
          COALESCE(inv.emisor_nombre, ''),
          COALESCE(inv.receptor_nombre, ''),
          COALESCE(inv.numero_factura, ''),
          COALESCE(inv.concepto, ''),
          COALESCE((SELECT GROUP_CONCAT(descripcion, ' ') FROM invoice_items WHERE invoice_id = inv.id), ''),
          COALESCE(inv.ocr_raw, '')
        FROM invoices inv;
      `);
    }
  } catch (ftsErr) {
    console.warn('Aviso: no se pudo inicializar o sincronizar la tabla virtual FTS5:', ftsErr);
  }
}

function runAdditiveColumnMigrations(db: Database.Database): void {
  const runMigration = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      // Column might already exist
    }
  };

  runMigration(`ALTER TABLE invoices ADD COLUMN informada_asesoria INTEGER DEFAULT 0;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN fecha_informada TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN impresa INTEGER DEFAULT 0;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN fecha_impresa TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN fecha_vencimiento TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN deducibilidad TEXT DEFAULT 'total';`);
  runMigration(`ALTER TABLE invoices ADD COLUMN motivo_deducibilidad TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN hash_duplicado TEXT;`);

  // Migraciones VeriFactu (RD 1007/2023 - Ley Antifraude y facturación verificable)
  runMigration(`ALTER TABLE invoices ADD COLUMN verifactu_estado TEXT DEFAULT 'expedida';`);
  runMigration(`ALTER TABLE invoices ADD COLUMN verifactu_hash TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN verifactu_prev_hash TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN verifactu_timestamp TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN verifactu_qr_url TEXT;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN es_rectificativa INTEGER DEFAULT 0;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN rectifica_factura_id INTEGER;`);
  runMigration(`CREATE INDEX IF NOT EXISTS idx_invoices_verifactu_hash ON invoices(verifactu_hash);`);
}

export function initSchema(db: Database.Database): void {
  if (initializedDatabases.has(db)) return;

  createCoreTables(db);
  createFullTextSearch(db);
  runAdditiveColumnMigrations(db);

  initializedDatabases.add(db);
}
