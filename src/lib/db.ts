import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { 
  Invoice, 
  InvoiceItem, 
  BusinessSettings, 
  QuarterStats, 
  FiscalHucha, 
  CalendarInvoiceEvent, 
  SubscriptionPriceAlert,
  YearOverYearComparison,
  PortalToken,
  getQuarterFromDate 
} from './types';
import { organizeInvoiceFile, relocateInvoiceFile, deleteInvoiceFile } from './storage';

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), 'facturas.sqlite');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!dbInstance) {
    const dbDir = path.dirname(DB_PATH);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    dbInstance = new Database(DB_PATH);
    // Hardening de concurrencia y rendimiento para SQLite WAL
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('busy_timeout = 10000'); // Espera hasta 10s ante bloqueos concurrentes (elimina SQLITE_BUSY instantáneo)
    dbInstance.pragma('synchronous = NORMAL'); // Balance óptimo entre velocidad SSD NVMe y durabilidad ACID
    dbInstance.pragma('cache_size = -64000'); // 64 MB de caché en RAM para acelerar búsquedas y analítica
    dbInstance.pragma('wal_autocheckpoint = 1000'); // Checkpoint periódico automático
    initTables(dbInstance);
  }
  return dbInstance;
}

function initTables(db: Database.Database) {
  db.exec(`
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
  `);

  // Initialize SQLite FTS5 Full-Text Search virtual table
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

  // Migrations for existing databases
  const runMigration = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      // Column might already exist
    }
  };

  runMigration(`ALTER TABLE invoices ADD COLUMN informada_asesoria INTEGER DEFAULT 0;`);
  runMigration(`ALTER TABLE invoices ADD COLUMN fecha_informada TEXT;`);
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

  // Recuperación automática de tareas huérfanas en la cola de background tras reinicio
  try {
    const { recoverStalledJobs } = require('./queue');
    recoverStalledJobs(true);
  } catch {}

  // Auto-heal any invoices with broken or un-moved uploads paths
  try {
    fixOrphanedUploadPaths();
  } catch (err) {
    console.error('Error al auto-reparar rutas de facturas:', err);
  }

  // Auto-update generic conceptos to specific product item names
  try {
    updateConceptosFromItems(db);
  } catch (err) {
    console.error('Error al auto-actualizar conceptos desde items:', err);
  }
}

// Invoices CRUD
export function getAllInvoices(filters?: {
  tipo?: string;
  ano?: number;
  trimestre?: number;
  estado_pago?: string;
  informada?: string | number;
  deducibilidad?: string;
  search?: string;
  ids?: number[];
  limit?: number;
  offset?: number;
}): Invoice[] {
  const db = getDb();
  let query = 'SELECT * FROM invoices WHERE 1=1';
  const params: any[] = [];

  if (filters?.ids && filters.ids.length > 0) {
    const placeholders = filters.ids.map(() => '?').join(',');
    query += ` AND id IN (${placeholders})`;
    params.push(...filters.ids);
  }

  if (filters?.tipo && filters.tipo !== 'todas') {
    query += ' AND tipo = ?';
    params.push(filters.tipo);
  }

  if (filters?.ano) {
    query += ' AND ano = ?';
    params.push(filters.ano);
  }

  if (filters?.trimestre && filters.trimestre > 0) {
    query += ' AND trimestre = ?';
    params.push(filters.trimestre);
  }

  if (filters?.estado_pago && filters.estado_pago !== 'todos') {
    query += ' AND estado_pago = ?';
    params.push(filters.estado_pago);
  }

  if (filters?.informada !== undefined && filters.informada !== 'todas') {
    const val = filters.informada === '1' || filters.informada === 1 || filters.informada === 'si' ? 1 : 0;
    query += ' AND (informada_asesoria = ?)';
    params.push(val);
  }

  if (filters?.deducibilidad && filters.deducibilidad !== 'todas') {
    query += ' AND deducibilidad = ?';
    params.push(filters.deducibilidad);
  }

  if (filters?.search && filters.search.trim().length > 0) {
    const s = `%${filters.search.trim()}%`;
    query += ' AND (numero_factura LIKE ? OR emisor_nombre LIKE ? OR emisor_cif LIKE ? OR concepto LIKE ? OR receptor_nombre LIKE ?)';
    params.push(s, s, s, s, s);
  }

  query += ' ORDER BY fecha DESC, id DESC';

  if (filters?.limit && filters.limit > 0) {
    query += ' LIMIT ?';
    params.push(filters.limit);
    if (filters?.offset && filters.offset > 0) {
      query += ' OFFSET ?';
      params.push(filters.offset);
    }
  }

  const invoices = db.prepare(query).all(...params) as Invoice[];

  return invoices;
}

export function getInvoicesPaginated(
  filters?: Parameters<typeof getAllInvoices>[0],
  page: number = 1,
  limit: number = 25
): { invoices: Invoice[]; total: number; page: number; totalPages: number } {
  const db = getDb();
  let whereClause = ' WHERE 1=1';
  const params: any[] = [];

  if (filters?.ids && filters.ids.length > 0) {
    const placeholders = filters.ids.map(() => '?').join(',');
    whereClause += ` AND id IN (${placeholders})`;
    params.push(...filters.ids);
  }

  if (filters?.tipo && filters.tipo !== 'todas') {
    whereClause += ' AND tipo = ?';
    params.push(filters.tipo);
  }

  if (filters?.ano) {
    whereClause += ' AND ano = ?';
    params.push(filters.ano);
  }

  if (filters?.trimestre && filters.trimestre > 0) {
    whereClause += ' AND trimestre = ?';
    params.push(filters.trimestre);
  }

  if (filters?.estado_pago && filters.estado_pago !== 'todos') {
    whereClause += ' AND estado_pago = ?';
    params.push(filters.estado_pago);
  }

  if (filters?.informada !== undefined && filters.informada !== 'todas') {
    const val = filters.informada === '1' || filters.informada === 1 || filters.informada === 'si' ? 1 : 0;
    whereClause += ' AND (informada_asesoria = ?)';
    params.push(val);
  }

  if (filters?.deducibilidad && filters.deducibilidad !== 'todas') {
    whereClause += ' AND deducibilidad = ?';
    params.push(filters.deducibilidad);
  }

  if (filters?.search && filters.search.trim().length > 0) {
    const s = `%${filters.search.trim()}%`;
    whereClause += ' AND (numero_factura LIKE ? OR emisor_nombre LIKE ? OR emisor_cif LIKE ? OR concepto LIKE ? OR receptor_nombre LIKE ?)';
    params.push(s, s, s, s, s);
  }

  const countRow = db.prepare(`SELECT count(*) as total FROM invoices ${whereClause}`).get(...params) as { total: number };
  const total = countRow ? countRow.total : 0;
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(100, limit));
  const offset = (safePage - 1) * safeLimit;

  const dataQuery = `SELECT * FROM invoices ${whereClause} ORDER BY fecha DESC, id DESC LIMIT ? OFFSET ?`;
  const invoices = db.prepare(dataQuery).all(...params, safeLimit, offset) as Invoice[];

  return {
    invoices,
    total,
    page: safePage,
    totalPages: Math.ceil(total / safeLimit) || 1,
  };
}

export function getInvoiceById(id: number): Invoice | undefined {
  const db = getDb();
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as Invoice | undefined;
  if (!invoice) return undefined;

  // Load items
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC').all(id) as InvoiceItem[];
  invoice.items = items;

  return invoice;
}

export function checkDuplicateInvoice(cif: string, numero: string, total: number, excludeId?: number): {
  isDuplicate: boolean;
  isSimilar?: boolean;
  duplicate?: Invoice;
  reason?: string;
} {
  const db = getDb();
  const cleanCif = (cif || '').trim().toUpperCase();
  const cleanNum = (numero || '').trim().toUpperCase();

  if (!cleanCif || !cleanNum) {
    return { isDuplicate: false };
  }

  // 1. Detección estricta de duplicado: mismo CIF de emisor y mismo número de factura
  let query = 'SELECT * FROM invoices WHERE UPPER(emisor_cif) = ? AND UPPER(numero_factura) = ?';
  const params: any[] = [cleanCif, cleanNum];

  if (excludeId) {
    query += ' AND id != ?';
    params.push(excludeId);
  }

  const exactMatch = db.prepare(query).get(...params) as Invoice | undefined;
  if (exactMatch) {
    return {
      isDuplicate: true,
      isSimilar: false,
      duplicate: exactMatch,
      reason: `Ya existe una factura registrada de este emisor (${cleanCif}) con el mismo número (${cleanNum}).`,
    };
  }

  // 2. Detección de coincidencia de importe (mismo emisor y total idéntico, pero con DISTINTO número de factura)
  // No es un duplicado contable (son compras/pedidos distintos del mismo proveedor), sino un aviso informativo.
  if (total > 0) {
    let similarQuery = 'SELECT * FROM invoices WHERE UPPER(emisor_cif) = ? AND ABS(total - ?) < 0.01';
    const similarParams: any[] = [cleanCif, total];
    if (excludeId) {
      similarQuery += ' AND id != ?';
      similarParams.push(excludeId);
    }
    similarQuery += ' LIMIT 1';
    const similarMatch = db.prepare(similarQuery).get(...similarParams) as Invoice | undefined;
    if (similarMatch) {
      return {
        isDuplicate: false,
        isSimilar: true,
        duplicate: similarMatch,
        reason: `Aviso informativo: Existe otra factura de ${cleanCif} con el mismo importe exacto (${total} €) pero con distinto número (${similarMatch.numero_factura}).`,
      };
    }
  }

  return { isDuplicate: false, isSimilar: false };
}

export function createInvoice(data: Omit<Invoice, 'id' | 'creado_en'>): Invoice {
  const db = getDb();
  const { ano, trimestre } = getQuarterFromDate(data.fecha);

  let archivo_ruta = data.archivo_ruta || null;
  if (archivo_ruta) {
    try {
      archivo_ruta = organizeInvoiceFile(archivo_ruta, {
        tipo: data.tipo,
        fecha: data.fecha,
        ano,
        trimestre,
        emisor_nombre: data.emisor_nombre,
        receptor_nombre: data.receptor_nombre,
        numero_factura: data.numero_factura,
        archivo_nombre_original: data.archivo_nombre_original,
        archivo_ruta,
      });
    } catch (err) {
      console.error('Error al organizar archivo en árbol de carpetas:', err);
    }
  }

  const hash_duplicado = `${(data.emisor_cif || '').trim().toUpperCase()}_${(data.numero_factura || '').trim().toUpperCase()}`;

  // Helper to check omitted non-product items (like SCRAP AEVAE recycling charges)
  const isOmittedItem = (desc: string) => {
    if (!desc) return true;
    const n = desc.trim().toLowerCase();
    return n === 'producto / servicio' || /scrap\s*aevae/i.test(n) || /\baevae\b/i.test(n);
  };

  // Prioritize specific product item names for concepto if generic (omitting SCRAP AEVAE)
  let concepto = (data.concepto || '').trim();
  if (data.items && Array.isArray(data.items) && data.items.length > 0) {
    const isGeneric = !concepto || 
      /^(compra de productos|compra de materiales|compra de insumos|compra de materias primas|compra de fertilizantes|compra de material|materiales agr[ií]colas|productos agr[ií]colas|compra \/ servicio|varios productos)/i.test(concepto) ||
      concepto.toLowerCase().startsWith('compra de');
    if (isGeneric) {
      const seen = new Set<string>();
      const names: string[] = [];
      for (const it of data.items) {
        const desc = (it.descripcion || '').trim();
        if (desc && !isOmittedItem(desc) && !seen.has(desc.toLowerCase())) {
          seen.add(desc.toLowerCase());
          names.push(desc);
        }
      }
      if (names.length > 0) {
        concepto = names.join(', ');
      }
    }
  }

  // Ensure any existing SCRAP AEVAE mentions are filtered out of concepto
  if (concepto && (/scrap\s*aevae/i.test(concepto) || /\baevae\b/i.test(concepto))) {
    const cleaned = concepto
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !isOmittedItem(s))
      .join(', ');
    if (cleaned) {
      concepto = cleaned;
    }
  }

  const stmt = db.prepare(`
    INSERT INTO invoices (
      tipo, numero_factura, fecha, fecha_vencimiento, trimestre, ano,
      emisor_nombre, emisor_cif, receptor_nombre, receptor_cif,
      concepto, categoria, base_imponible, tipo_iva, cuota_iva,
      tipo_irpf, cuota_irpf, total, metodo_pago, estado_pago,
      informada_asesoria, fecha_informada, deducibilidad, motivo_deducibilidad,
      hash_duplicado, archivo_nombre_original, archivo_ruta, archivo_mime, ocr_raw
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?
    )
  `);

  const result = stmt.run(
    data.tipo,
    data.numero_factura,
    data.fecha,
    data.fecha_vencimiento || data.fecha,
    trimestre,
    ano,
    data.emisor_nombre,
    data.emisor_cif,
    data.receptor_nombre || null,
    data.receptor_cif || null,
    concepto || '',
    data.categoria || 'Otros Gastos Deducibles',
    data.base_imponible || 0,
    data.tipo_iva || 0,
    data.cuota_iva || 0,
    data.tipo_irpf || 0,
    data.cuota_irpf || 0,
    data.total || 0,
    data.metodo_pago || 'Transferencia',
    data.estado_pago || 'pendiente',
    data.informada_asesoria ? 1 : 0,
    data.fecha_informada || null,
    data.deducibilidad || 'total',
    data.motivo_deducibilidad || null,
    hash_duplicado,
    data.archivo_nombre_original || null,
    archivo_ruta || null,
    data.archivo_mime || null,
    data.ocr_raw || null
  );

  const invoiceId = Number(result.lastInsertRowid);

  // Insert items if available
  if (data.items && Array.isArray(data.items) && data.items.length > 0) {
    const itemStmt = db.prepare(`
      INSERT INTO invoice_items (invoice_id, descripcion, cantidad, precio_unitario, total_linea, tipo_iva)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertMany = db.transaction((items: InvoiceItem[]) => {
      for (const it of items) {
        itemStmt.run(
          invoiceId,
          it.descripcion,
          it.cantidad || 1,
          it.precio_unitario || 0,
          it.total_linea || 0,
          it.tipo_iva !== undefined && it.tipo_iva !== null ? Number(it.tipo_iva) : (data.tipo_iva && Number(data.tipo_iva) > 0 ? Number(data.tipo_iva) : 21)
        );
      }
    });
    insertMany(data.items);
  }

  syncInvoiceToFts(invoiceId);

  // Cumplimiento VeriFactu: sellado criptográfico automático encadenado para facturas emitidas
  if (data.tipo === 'emitida' && (data as any).verifactu_estado !== 'borrador') {
    try {
      const { sealInvoiceWithVeriFactu } = require('./verifactu');
      sealInvoiceWithVeriFactu(invoiceId);
    } catch (vfErr) {
      console.warn('Aviso al sellar VeriFactu en createInvoice:', vfErr);
    }
  }

  return getInvoiceById(invoiceId)!;
}

export function syncInvoiceToFts(invoiceId: number): void {
  const db = getDb();
  try {
    const inv = db.prepare('SELECT id, emisor_nombre, receptor_nombre, numero_factura, concepto, ocr_raw FROM invoices WHERE id = ?').get(invoiceId) as any;
    if (!inv) return;
    const items = db.prepare('SELECT descripcion FROM invoice_items WHERE invoice_id = ?').all(invoiceId) as { descripcion: string }[];
    const itemsText = items.map(i => i.descripcion).join(' ');

    db.prepare('DELETE FROM invoices_fts WHERE invoice_id = ?').run(String(invoiceId));
    db.prepare(`
      INSERT INTO invoices_fts (invoice_id, emisor, receptor, numero, concepto, items, ocr_content)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(inv.id),
      inv.emisor_nombre || '',
      inv.receptor_nombre || '',
      inv.numero_factura || '',
      inv.concepto || '',
      itemsText,
      inv.ocr_raw || ''
    );
  } catch (err) {
    console.warn('Aviso al sincronizar FTS para factura ID ' + invoiceId, err);
  }
}

export function updateInvoice(id: number, data: Partial<Invoice>, force: boolean = false): Invoice | undefined {
  const db = getDb();
  const current = getInvoiceById(id);
  if (!current) return undefined;

  const settings = getSettings();
  const verifactuEstricto = settings.verifactu_modo_estricto === true;

  // Protección de inmutabilidad VeriFactu: solo si el modo estricto está explícitamente activado
  if (verifactuEstricto && !force && current.tipo === 'emitida' && current.verifactu_estado === 'expedida') {
    const fiscalChanged =
      (data.total !== undefined && Math.abs(data.total - current.total) > 0.001) ||
      (data.base_imponible !== undefined && Math.abs(data.base_imponible - current.base_imponible) > 0.001) ||
      (data.cuota_iva !== undefined && Math.abs(data.cuota_iva - current.cuota_iva) > 0.001) ||
      (data.numero_factura !== undefined && data.numero_factura !== current.numero_factura) ||
      (data.fecha !== undefined && data.fecha !== current.fecha);

    if (fiscalChanged) {
      throw new Error(`Inmutabilidad VeriFactu: La factura ${current.numero_factura} ya está expedida y sellada. Los importes y numeraciones fiscales son inalterables mientras el Modo Estricto VeriFactu esté activado.`);
    }
  }

  let ano = current.ano;
  let trimestre = current.trimestre;
  if (data.fecha) {
    const q = getQuarterFromDate(data.fecha);
    ano = q.ano;
    trimestre = q.trimestre;
  }

  // Relocate file in storage hierarchy if relevant metadata changed
  let archivo_ruta = data.archivo_ruta !== undefined ? data.archivo_ruta : current.archivo_ruta;
  if (archivo_ruta) {
    try {
      const merged = {
        tipo: data.tipo ?? current.tipo,
        fecha: data.fecha ?? current.fecha,
        ano,
        trimestre,
        emisor_nombre: data.emisor_nombre ?? current.emisor_nombre,
        receptor_nombre: data.receptor_nombre ?? current.receptor_nombre,
        numero_factura: data.numero_factura ?? current.numero_factura,
        archivo_nombre_original: data.archivo_nombre_original ?? current.archivo_nombre_original,
        archivo_ruta,
      };
      const relocated = relocateInvoiceFile(archivo_ruta, merged);
      if (relocated) {
        archivo_ruta = relocated;
      }
    } catch (err) {
      console.error('Error al reubicar archivo en árbol de carpetas:', err);
    }
  }

  const stmt = db.prepare(`
    UPDATE invoices SET
      tipo = COALESCE(?, tipo),
      numero_factura = COALESCE(?, numero_factura),
      fecha = COALESCE(?, fecha),
      fecha_vencimiento = COALESCE(?, fecha_vencimiento),
      trimestre = COALESCE(?, trimestre),
      ano = COALESCE(?, ano),
      emisor_nombre = COALESCE(?, emisor_nombre),
      emisor_cif = COALESCE(?, emisor_cif),
      receptor_nombre = COALESCE(?, receptor_nombre),
      receptor_cif = COALESCE(?, receptor_cif),
      concepto = COALESCE(?, concepto),
      categoria = COALESCE(?, categoria),
      base_imponible = COALESCE(?, base_imponible),
      tipo_iva = COALESCE(?, tipo_iva),
      cuota_iva = COALESCE(?, cuota_iva),
      tipo_irpf = COALESCE(?, tipo_irpf),
      cuota_irpf = COALESCE(?, cuota_irpf),
      total = COALESCE(?, total),
      metodo_pago = COALESCE(?, metodo_pago),
      estado_pago = COALESCE(?, estado_pago),
      informada_asesoria = COALESCE(?, informada_asesoria),
      fecha_informada = COALESCE(?, fecha_informada),
      deducibilidad = COALESCE(?, deducibilidad),
      motivo_deducibilidad = COALESCE(?, motivo_deducibilidad),
      archivo_nombre_original = COALESCE(?, archivo_nombre_original),
      archivo_ruta = COALESCE(?, archivo_ruta),
      archivo_mime = COALESCE(?, archivo_mime)
    WHERE id = ?
  `);

  stmt.run(
    data.tipo,
    data.numero_factura,
    data.fecha,
    data.fecha_vencimiento,
    trimestre,
    ano,
    data.emisor_nombre,
    data.emisor_cif,
    data.receptor_nombre,
    data.receptor_cif,
    data.concepto,
    data.categoria,
    data.base_imponible,
    data.tipo_iva,
    data.cuota_iva,
    data.tipo_irpf,
    data.cuota_irpf,
    data.total,
    data.metodo_pago,
    data.estado_pago,
    data.informada_asesoria !== undefined ? (data.informada_asesoria ? 1 : 0) : null,
    data.fecha_informada !== undefined ? data.fecha_informada : null,
    data.deducibilidad,
    data.motivo_deducibilidad,
    data.archivo_nombre_original,
    archivo_ruta,
    data.archivo_mime,
    id
  );

  // Update items if specified
  if (data.items !== undefined && Array.isArray(data.items)) {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
    if (data.items.length > 0) {
      const itemStmt = db.prepare(`
        INSERT INTO invoice_items (invoice_id, descripcion, cantidad, precio_unitario, total_linea, tipo_iva)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const it of data.items) {
        itemStmt.run(
          id,
          it.descripcion,
          it.cantidad || 1,
          it.precio_unitario || 0,
          it.total_linea || 0,
          it.tipo_iva !== undefined && it.tipo_iva !== null ? Number(it.tipo_iva) : (data.tipo_iva && Number(data.tipo_iva) > 0 ? Number(data.tipo_iva) : 21)
        );
      }
    }
  }

  syncInvoiceToFts(id);

  if (current.tipo === 'emitida') {
    try {
      const { rechainVeriFactuLedger } = require('./verifactu');
      rechainVeriFactuLedger();
    } catch (e: any) {
      console.warn('Advertencia reencadenando VeriFactu tras edición:', e.message);
    }
  }

  return getInvoiceById(id);
}

export function deleteInvoice(id: number, force: boolean = false): boolean {
  const db = getDb();
  const invoice = getInvoiceById(id);
  if (!invoice) return false;

  const settings = getSettings();
  const verifactuEstricto = settings.verifactu_modo_estricto === true;

  // Inmutabilidad legal VeriFactu: solo se bloquea si el modo estricto está explícitamente activado
  if (verifactuEstricto && !force && invoice.tipo === 'emitida' && invoice.verifactu_estado === 'expedida') {
    throw new Error(`Inmutabilidad VeriFactu: La factura expedida ${invoice.numero_factura} no puede ser eliminada mientras el Modo Estricto VeriFactu esté activado.`);
  }

  // Clean up physical file and empty parent folders
  if (invoice.archivo_ruta) {
    deleteInvoiceFile(invoice.archivo_ruta);
  }

  // Delete invoice items
  db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);

  try {
    db.prepare('DELETE FROM invoices_fts WHERE invoice_id = ?').run(String(id));
  } catch {}

  const result = db.prepare('DELETE FROM invoices WHERE id = ?').run(id);

  // Si era una factura emitida y se eliminó, reencadenar el ledger automáticamente para mantenerlo íntegro
  if (invoice.tipo === 'emitida' && result.changes > 0) {
    try {
      const { rechainVeriFactuLedger } = require('./verifactu');
      rechainVeriFactuLedger();
    } catch (e: any) {
      console.warn('Advertencia reencadenando VeriFactu tras eliminación:', e.message);
    }
  }

  return result.changes > 0;
}

export function batchMarkInvoicesReported(ids: number[], informada: boolean = true): number {
  if (!ids || ids.length === 0) return 0;
  const db = getDb();
  const placeholders = ids.map(() => '?').join(',');
  const stmt = db.prepare(`
    UPDATE invoices SET
      informada_asesoria = ?,
      fecha_informada = ?
    WHERE id IN (${placeholders})
  `);
  const now = informada ? new Date().toISOString().split('T')[0] : null;
  const result = stmt.run(informada ? 1 : 0, now, ...ids);
  return result.changes;
}

export function markQuarterInvoicesReported(ano: number, trimestre: number, informada: boolean = true): number {
  const db = getDb();
  let sql = 'UPDATE invoices SET informada_asesoria = ?, fecha_informada = ? WHERE ano = ?';
  const params: any[] = [informada ? 1 : 0, informada ? new Date().toISOString().split('T')[0] : null, ano];
  if (trimestre > 0) {
    sql += ' AND trimestre = ?';
    params.push(trimestre);
  }
  const result = db.prepare(sql).run(...params);
  return result.changes;
}

export function getQuarterStats(ano: number, trimestre?: number): QuarterStats {
  const db = getDb();

  let whereClause = 'WHERE ano = ?';
  const params: any[] = [ano];
  if (trimestre && trimestre > 0) {
    whereClause += ' AND trimestre = ?';
    params.push(trimestre);
  }

  const emitidas = db.prepare(`
    SELECT 
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(cuota_irpf), 0) as total_irpf,
      COALESCE(SUM(total), 0) as total_total
    FROM invoices 
    ${whereClause} AND tipo = 'emitida'
  `).get(...params) as any;

  const recibidas = db.prepare(`
    SELECT 
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(cuota_irpf), 0) as total_irpf,
      COALESCE(SUM(total), 0) as total_total
    FROM invoices 
    ${whereClause} AND tipo = 'recibida'
  `).get(...params) as any;

  const statusCounts = db.prepare(`
    SELECT 
      COALESCE(SUM(CASE WHEN informada_asesoria = 1 THEN 1 ELSE 0 END), 0) as informadas,
      COALESCE(SUM(CASE WHEN informada_asesoria = 0 OR informada_asesoria IS NULL THEN 1 ELSE 0 END), 0) as pendientes
    FROM invoices 
    ${whereClause}
  `).get(...params) as any;

  const total_ingresos_base = Number(emitidas.total_base || 0);
  const total_ingresos_iva = Number(emitidas.total_iva || 0);
  const total_ingresos_irpf = Number(emitidas.total_irpf || 0);
  const total_ingresos_total = Number(emitidas.total_total || 0);

  const total_gastos_base = Number(recibidas.total_base || 0);
  const total_gastos_iva = Number(recibidas.total_iva || 0);
  const total_gastos_irpf = Number(recibidas.total_irpf || 0);
  const total_gastos_total = Number(recibidas.total_total || 0);

  return {
    trimestre: trimestre || 0,
    ano,
    total_ingresos_base,
    total_ingresos_iva,
    total_ingresos_irpf,
    total_ingresos_total,
    num_emitidas: Number(emitidas.count || 0),
    total_gastos_base,
    total_gastos_iva,
    total_gastos_irpf,
    total_gastos_total,
    num_recibidas: Number(recibidas.count || 0),
    num_informadas: Number(statusCounts?.informadas || 0),
    num_pendientes: Number(statusCounts?.pendientes || 0),
    balance_iva: Number((total_ingresos_iva - total_gastos_iva).toFixed(2)),
    resultado_neto: Number((total_ingresos_base - total_gastos_base).toFixed(2)),
  };
}

export function calculateInvoicesStats(invoices: Invoice[], ano?: number, trimestre?: number): QuarterStats {
  const emitidas = invoices.filter((i) => i.tipo === 'emitida');
  const recibidas = invoices.filter((i) => i.tipo === 'recibida');

  const total_ingresos_base = Number(emitidas.reduce((sum, i) => sum + (Number(i.base_imponible) || 0), 0).toFixed(2));
  const total_ingresos_iva = Number(emitidas.reduce((sum, i) => sum + (Number(i.cuota_iva) || 0), 0).toFixed(2));
  const total_ingresos_irpf = Number(emitidas.reduce((sum, i) => sum + (Number(i.cuota_irpf) || 0), 0).toFixed(2));
  const total_ingresos_total = Number(emitidas.reduce((sum, i) => sum + (Number(i.total) || 0), 0).toFixed(2));

  const total_gastos_base = Number(recibidas.reduce((sum, i) => sum + (Number(i.base_imponible) || 0), 0).toFixed(2));
  const total_gastos_iva = Number(recibidas.reduce((sum, i) => sum + (Number(i.cuota_iva) || 0), 0).toFixed(2));
  const total_gastos_irpf = Number(recibidas.reduce((sum, i) => sum + (Number(i.cuota_irpf) || 0), 0).toFixed(2));
  const total_gastos_total = Number(recibidas.reduce((sum, i) => sum + (Number(i.total) || 0), 0).toFixed(2));

  const num_informadas = invoices.filter((i) => i.informada_asesoria === 1).length;
  const num_pendientes = invoices.filter((i) => !i.informada_asesoria).length;

  return {
    trimestre: trimestre || 0,
    ano: ano || (invoices[0]?.ano || new Date().getFullYear()),
    total_ingresos_base,
    total_ingresos_iva,
    total_ingresos_irpf,
    total_ingresos_total,
    num_emitidas: emitidas.length,
    total_gastos_base,
    total_gastos_iva,
    total_gastos_irpf,
    total_gastos_total,
    num_recibidas: recibidas.length,
    num_informadas,
    num_pendientes,
    balance_iva: Number((total_ingresos_iva - total_gastos_iva).toFixed(2)),
    resultado_neto: Number((total_ingresos_base - total_gastos_base).toFixed(2)),
  };
}

// Option 2: Hucha de Hacienda calculation
export function getHuchaFiscal(ano: number, trimestre?: number): FiscalHucha {
  const db = getDb();
  let where = 'WHERE ano = ?';
  const params: any[] = [ano];
  if (trimestre && trimestre > 0) {
    where += ' AND trimestre = ?';
    params.push(trimestre);
  }

  // IVA Repercutido (ventas)
  const emitidas = db.prepare(`
    SELECT 
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(cuota_iva), 0) as iva,
      COALESCE(SUM(cuota_irpf), 0) as irpf,
      COALESCE(SUM(total), 0) as total
    FROM invoices ${where} AND tipo = 'emitida'
  `).get(...params) as any;

  // IVA Soportado DEDUCIBLE (compras donde deducibilidad != 'ticket_simplificado')
  const recibidasDeducibles = db.prepare(`
    SELECT 
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(cuota_iva), 0) as iva
    FROM invoices ${where} AND tipo = 'recibida' AND (deducibilidad IS NULL OR deducibilidad != 'ticket_simplificado')
  `).get(...params) as any;

  // Gastos totales (incluyendo tickets que son deducibles en IRPF)
  const recibidasTotal = db.prepare(`
    SELECT 
      COALESCE(SUM(base_imponible), 0) as base,
      COALESCE(SUM(total), 0) as total
    FROM invoices ${where} AND tipo = 'recibida'
  `).get(...params) as any;

  const total_facturado_neto = Number(emitidas.base || 0);
  const iva_repercutido = Number(emitidas.iva || 0);
  const iva_soportado_deducible = Number(recibidasDeducibles.iva || 0);
  const irpf_retenido_ventas = Number(emitidas.irpf || 0);

  // Reserva IVA (Modelo 303: si repercutido > soportado, hay que reservarlo íntegro)
  const balance_iva = iva_repercutido - iva_soportado_deducible;
  const reserva_iva = Math.max(0, Number(balance_iva.toFixed(2)));

  // Rendimiento neto para IRPF = Base Ingresos - Base Gastos
  const rendimiento_neto = total_facturado_neto - Number(recibidasTotal.base || 0);
  // Estimación Modelo 130: 20% del rendimiento neto menos retenciones en factura
  const pago_fraccionado_irpf = rendimiento_neto > 0 ? (rendimiento_neto * 0.20) - irpf_retenido_ventas : 0;
  const reserva_irpf = Math.max(0, Number(pago_fraccionado_irpf.toFixed(2)));

  const total_reserva_hacienda = Number((reserva_iva + reserva_irpf).toFixed(2));
  
  // Dinero real disponible = Cobros netos - Pagos reales - Hucha fiscal
  const cobrado_real = Number(emitidas.total || 0);
  const pagado_real = Number(recibidasTotal.total || 0);
  const dinero_disponible_real = Number((cobrado_real - pagado_real - total_reserva_hacienda).toFixed(2));

  return {
    total_facturado_neto,
    reserva_iva,
    reserva_irpf,
    total_reserva_hacienda,
    dinero_disponible_real,
  };
}

// Option 3: Calendars (Cobros vs Pagos)
export function getCalendarEvents(tipo?: 'emitida' | 'recibida', ano?: number, mes?: number): CalendarInvoiceEvent[] {
  const db = getDb();
  let sql = 'SELECT * FROM invoices WHERE 1=1';
  const params: any[] = [];

  if (tipo) {
    sql += ' AND tipo = ?';
    params.push(tipo);
  }

  if (ano) {
    sql += " AND (ano = ? OR strftime('%Y', fecha_vencimiento) = ?)";
    params.push(ano, String(ano));
  }

  if (mes && mes > 0) {
    const mesStr = mes < 10 ? `0${mes}` : `${mes}`;
    sql += " AND strftime('%m', COALESCE(fecha_vencimiento, fecha)) = ?";
    params.push(mesStr);
  }

  sql += ' ORDER BY COALESCE(fecha_vencimiento, fecha) ASC';

  const rows = db.prepare(sql).all(...params) as Invoice[];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return rows.map((inv) => {
    const dueStr = inv.fecha_vencimiento || inv.fecha;
    const dueDate = new Date(dueStr);
    dueDate.setHours(0, 0, 0, 0);

    const diffTime = dueDate.getTime() - today.getTime();
    const dias_restantes = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    const vencida = dias_restantes < 0 && inv.estado_pago === 'pendiente';

    return {
      id: inv.id,
      tipo: inv.tipo,
      numero_factura: inv.numero_factura,
      contraparte: inv.tipo === 'emitida' ? (inv.receptor_nombre || 'Cliente Final') : inv.emisor_nombre,
      cif: inv.tipo === 'emitida' ? (inv.receptor_cif || '-') : inv.emisor_cif,
      fecha_emision: inv.fecha,
      fecha_vencimiento: dueStr,
      total: inv.total,
      estado_pago: inv.estado_pago,
      dias_restantes,
      vencida,
    };
  });
}

// Product search across invoices
export function searchProducts(query: string): any[] {
  const db = getDb();
  const s = `%${query.trim()}%`;
  return db.prepare(`
    SELECT 
      ii.id as item_id,
      ii.descripcion,
      ii.cantidad,
      ii.precio_unitario,
      ii.total_linea,
      inv.id as invoice_id,
      inv.tipo,
      inv.numero_factura,
      inv.fecha,
      inv.emisor_nombre,
      inv.receptor_nombre,
      inv.categoria
    FROM invoice_items ii
    JOIN invoices inv ON ii.invoice_id = inv.id
    WHERE ii.descripcion LIKE ?
    ORDER BY inv.fecha DESC
    LIMIT 100
  `).all(s);
}

// Option 5: Full-Text Search inside PDFs and raw OCR text (FTS5 + LIKE fallback)
export function searchFullTextInInvoices(query: string): Array<{
  invoice: Invoice;
  matchedIn: 'ocr_raw' | 'concepto' | 'items' | 'emisor' | 'numero';
  snippet: string;
}> {
  const db = getDb();
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  // 1. Try SQLite FTS5 for ultra-fast tokenized and accent-insensitive retrieval
  try {
    const ftsQuery = cleanQ.replace(/['"*^(){}:~-]/g, ' ').trim();
    if (ftsQuery) {
      const formattedMatch = ftsQuery
        .split(/\s+/)
        .filter(Boolean)
        .map((term) => `"${term}"*`)
        .join(' AND ');

      const ftsRows = db.prepare(`
        SELECT 
          invoice_id,
          snippet(invoices_fts, 5, '<b>', '</b>', '...', 15) as item_snippet,
          snippet(invoices_fts, 6, '<b>', '</b>', '...', 25) as ocr_snippet
        FROM invoices_fts 
        WHERE invoices_fts MATCH ?
        LIMIT 60
      `).all(formattedMatch) as Array<{ invoice_id: string; item_snippet?: string; ocr_snippet?: string }>;

      if (ftsRows.length > 0) {
        const ids = ftsRows.map((r) => Number(r.invoice_id)).filter((id) => Number.isFinite(id) && id > 0);
        const invoices = getAllInvoices({ ids });
        const idMap = new Map(invoices.map((inv) => [inv.id, inv]));

        const results: Array<{
          invoice: Invoice;
          matchedIn: 'ocr_raw' | 'concepto' | 'items' | 'emisor' | 'numero';
          snippet: string;
        }> = [];

        for (const r of ftsRows) {
          const inv = idMap.get(Number(r.invoice_id));
          if (!inv) continue;

          let matchedIn: 'ocr_raw' | 'concepto' | 'items' | 'emisor' | 'numero' = 'concepto';
          let snippet = '';
          const lowerQ = cleanQ.toLowerCase();

          if (inv.emisor_nombre && inv.emisor_nombre.toLowerCase().includes(lowerQ)) {
            matchedIn = 'emisor';
            snippet = `Proveedor: ${inv.emisor_nombre}`;
          } else if (inv.numero_factura && inv.numero_factura.toLowerCase().includes(lowerQ)) {
            matchedIn = 'numero';
            snippet = `Factura Nº: ${inv.numero_factura}`;
          } else if (inv.concepto && inv.concepto.toLowerCase().includes(lowerQ)) {
            matchedIn = 'concepto';
            snippet = inv.concepto;
          } else if (r.item_snippet && r.item_snippet.includes('<b>')) {
            matchedIn = 'items';
            snippet = r.item_snippet.replace(/<\/?b>/g, '');
          } else if (r.ocr_snippet && r.ocr_snippet.includes('<b>')) {
            matchedIn = 'ocr_raw';
            snippet = r.ocr_snippet.replace(/<\/?b>/g, '');
          } else {
            matchedIn = 'ocr_raw';
            snippet = inv.concepto || inv.emisor_nombre || '';
          }

          results.push({ invoice: inv, matchedIn, snippet });
        }

        if (results.length > 0) {
          return results;
        }
      }
    }
  } catch (ftsError) {
    // If FTS encountered unexpected syntax, gracefully fall back to LIKE search below
  }

  // 2. Standard LIKE fallback
  const s = `%${cleanQ}%`;
  const rows = db.prepare(`
    SELECT DISTINCT
      inv.*,
      (SELECT GROUP_CONCAT(descripcion, ' | ') FROM invoice_items WHERE invoice_id = inv.id) as all_items
    FROM invoices inv
    LEFT JOIN invoice_items ii ON ii.invoice_id = inv.id
    WHERE 
      inv.ocr_raw LIKE ? OR
      inv.concepto LIKE ? OR
      inv.emisor_nombre LIKE ? OR
      inv.receptor_nombre LIKE ? OR
      inv.numero_factura LIKE ? OR
      ii.descripcion LIKE ?
    ORDER BY inv.fecha DESC
    LIMIT 60
  `).all(s, s, s, s, s, s) as any[];

  return rows.map((row) => {
    let matchedIn: 'ocr_raw' | 'concepto' | 'items' | 'emisor' | 'numero' = 'concepto';
    let snippet = '';

    const lowerQ = cleanQ.toLowerCase();

    if (row.all_items && row.all_items.toLowerCase().includes(lowerQ)) {
      matchedIn = 'items';
      snippet = row.all_items;
    } else if (row.concepto && row.concepto.toLowerCase().includes(lowerQ)) {
      matchedIn = 'concepto';
      snippet = row.concepto;
    } else if (row.emisor_nombre && row.emisor_nombre.toLowerCase().includes(lowerQ)) {
      matchedIn = 'emisor';
      snippet = `Proveedor: ${row.emisor_nombre}`;
    } else if (row.numero_factura && row.numero_factura.toLowerCase().includes(lowerQ)) {
      matchedIn = 'numero';
      snippet = `Factura Nº: ${row.numero_factura}`;
    } else if (row.ocr_raw && row.ocr_raw.toLowerCase().includes(lowerQ)) {
      matchedIn = 'ocr_raw';
      const idx = row.ocr_raw.toLowerCase().indexOf(lowerQ);
      const start = Math.max(0, idx - 40);
      const end = Math.min(row.ocr_raw.length, idx + cleanQ.length + 40);
      snippet = '...' + row.ocr_raw.substring(start, end).replace(/[\r\n\t\\"]/g, ' ') + '...';
    }

    const { all_items, ...inv } = row;
    return {
      invoice: inv as Invoice,
      matchedIn,
      snippet,
    };
  });
}

// Option 4: Business Intelligence & Analytics
export function getAnalyticsData(ano: number) {
  const db = getDb();

  // Categories breakdown
  const categoryExpenses = db.prepare(`
    SELECT 
      categoria,
      COUNT(*) as count,
      COALESCE(SUM(base_imponible), 0) as total_base,
      COALESCE(SUM(total), 0) as total_gasto
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
    ORDER BY total_gasto DESC
  `).all(ano) as any[];

  // Quarterly comparison
  const quarterly = [1, 2, 3, 4].map((t) => {
    const stats = getQuarterStats(ano, t);
    return {
      trimestre: t,
      ingresos: stats.total_ingresos_base,
      gastos: stats.total_gastos_base,
      iva_pagar: stats.balance_iva,
      neto: stats.resultado_neto,
      num_facturas: stats.num_emitidas + stats.num_recibidas,
    };
  });

  // Top suppliers
  const topSuppliers = db.prepare(`
    SELECT 
      emisor_nombre,
      emisor_cif,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_facturado
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY emisor_cif
    ORDER BY total_facturado DESC
    LIMIT 6
  `).all(ano) as any[];

  // Top clients
  const topClients = db.prepare(`
    SELECT 
      COALESCE(receptor_nombre, 'Cliente General') as cliente,
      receptor_cif,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_ingreso
    FROM invoices
    WHERE ano = ? AND tipo = 'emitida'
    GROUP BY receptor_cif, receptor_nombre
    ORDER BY total_ingreso DESC
    LIMIT 6
  `).all(ano) as any[];

  // Deductibility audit summary
  const auditDeducibilidad = db.prepare(`
    SELECT 
      COALESCE(deducibilidad, 'total') as status,
      COUNT(*) as count,
      COALESCE(SUM(cuota_iva), 0) as total_iva,
      COALESCE(SUM(total), 0) as total_importe
    FROM invoices
    WHERE ano = ? AND tipo = 'recibida'
    GROUP BY deducibilidad
  `).all(ano) as any[];

  // Monthly cashflow (1..12)
  const monthlyRows = db.prepare(`
    SELECT
      CAST(strftime('%m', fecha) AS INTEGER) as mes,
      tipo,
      COALESCE(SUM(total), 0) as total_importe
    FROM invoices
    WHERE ano = ? AND fecha IS NOT NULL AND length(fecha) >= 7
    GROUP BY mes, tipo
  `).all(ano) as Array<{ mes: number; tipo: string; total_importe: number }>;

  const monthLabels = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const monthlyMap = new Map<number, { ingresos: number; gastos: number }>();
  for (let m = 1; m <= 12; m++) {
    monthlyMap.set(m, { ingresos: 0, gastos: 0 });
  }
  for (const row of monthlyRows) {
    const entry = monthlyMap.get(row.mes);
    if (!entry) continue;
    if (row.tipo === 'emitida') entry.ingresos += Number(row.total_importe) || 0;
    else if (row.tipo === 'recibida') entry.gastos += Number(row.total_importe) || 0;
  }
  const monthlyCashflow = Array.from({ length: 12 }, (_, idx) => {
    const mes = idx + 1;
    const vals = monthlyMap.get(mes) || { ingresos: 0, gastos: 0 };
    return {
      mes,
      label: monthLabels[idx],
      ingresos: Number(vals.ingresos.toFixed(2)),
      gastos: Number(vals.gastos.toFixed(2)),
      neto: Number((vals.ingresos - vals.gastos).toFixed(2)),
    };
  });

  return {
    ano,
    categoryExpenses,
    quarterly,
    monthlyCashflow,
    topSuppliers,
    topClients,
    auditDeducibilidad,
  };
}

// Option 4: Subscription & Recurring Services Price Alert Detector
export function getSubscriptionPriceAlerts(ano: number): SubscriptionPriceAlert[] {
  const db = getDb();

  // Find all distinct suppliers with multiple invoices in recent history
  const suppliers = db.prepare(`
    SELECT 
      emisor_cif,
      emisor_nombre,
      categoria,
      COUNT(*) as total_facturas
    FROM invoices
    WHERE tipo = 'recibida'
    GROUP BY emisor_cif
    HAVING total_facturas >= 2
  `).all() as any[];

  const alerts: SubscriptionPriceAlert[] = [];

  for (const sup of suppliers) {
    const invoices = db.prepare(`
      SELECT id, numero_factura, fecha, total, categoria, emisor_nombre, emisor_cif
      FROM invoices
      WHERE tipo = 'recibida' AND emisor_cif = ?
      ORDER BY fecha DESC, id DESC
      LIMIT 2
    `).all(sup.emisor_cif) as Invoice[];

    if (invoices.length >= 2) {
      const latest = invoices[0];
      const previous = invoices[1];

      const diferencia_eur = Number((latest.total - previous.total).toFixed(2));
      const diferencia_pct = previous.total > 0 
        ? Number(((diferencia_eur / previous.total) * 100).toFixed(1))
        : 0;

      alerts.push({
        emisor_nombre: latest.emisor_nombre,
        emisor_cif: latest.emisor_cif,
        categoria: latest.categoria,
        ultimo_total: latest.total,
        ultima_fecha: latest.fecha,
        ultimo_numero: latest.numero_factura,
        anterior_total: previous.total,
        anterior_fecha: previous.fecha,
        anterior_numero: previous.numero_factura,
        diferencia_eur,
        diferencia_pct,
        es_subida: diferencia_pct > 0.5,
        es_bajada: diferencia_pct < -0.5,
        num_facturas_historicas: sup.total_facturas,
      });
    }
  }

  // Sort by highest percentage increase first
  alerts.sort((a, b) => b.diferencia_pct - a.diferencia_pct);
  return alerts;
}

// Option 4: Year over Year Comparison (YoY)
export function getYearOverYearComparison(anoActual: number, anoAnterior: number = anoActual - 1): YearOverYearComparison {
  const db = getDb();

  const statsActual = getQuarterStats(anoActual);
  const statsAnterior = getQuarterStats(anoAnterior);

  const calcDiffPct = (actual: number, anterior: number) => {
    if (anterior === 0) return actual > 0 ? 100 : 0;
    return Number((((actual - anterior) / Math.abs(anterior)) * 100).toFixed(1));
  };

  const ingresos_diff_pct = calcDiffPct(statsActual.total_ingresos_base, statsAnterior.total_ingresos_base);
  const gastos_diff_pct = calcDiffPct(statsActual.total_gastos_base, statsAnterior.total_gastos_base);
  const neto_diff_pct = calcDiffPct(statsActual.resultado_neto, statsAnterior.resultado_neto);

  // Compare quarters (1T, 2T, 3T, 4T)
  const trimestres = [1, 2, 3, 4].map((t) => {
    const act = getQuarterStats(anoActual, t);
    const ant = getQuarterStats(anoAnterior, t);
    return {
      trimestre: t,
      ingresos_actual: act.total_ingresos_base,
      ingresos_anterior: ant.total_ingresos_base,
      gastos_actual: act.total_gastos_base,
      gastos_anterior: ant.total_gastos_base,
      neto_actual: act.resultado_neto,
      neto_anterior: ant.resultado_neto,
    };
  });

  // Compare categories
  const categoriesActual = db.prepare(`
    SELECT categoria, COALESCE(SUM(total), 0) as total
    FROM invoices WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
  `).all(anoActual) as { categoria: string; total: number }[];

  const categoriesAnterior = db.prepare(`
    SELECT categoria, COALESCE(SUM(total), 0) as total
    FROM invoices WHERE ano = ? AND tipo = 'recibida'
    GROUP BY categoria
  `).all(anoAnterior) as { categoria: string; total: number }[];

  const mapAnterior: Record<string, number> = {};
  categoriesAnterior.forEach((c) => { mapAnterior[c.categoria] = c.total; });

  const allCategories = Array.from(new Set([
    ...categoriesActual.map((c) => c.categoria),
    ...categoriesAnterior.map((c) => c.categoria),
  ]));

  const categorias = allCategories.map((cat) => {
    const actual = categoriesActual.find((c) => c.categoria === cat)?.total || 0;
    const anterior = mapAnterior[cat] || 0;
    return {
      categoria: cat,
      total_actual: Number(actual.toFixed(2)),
      total_anterior: Number(anterior.toFixed(2)),
      diff_pct: calcDiffPct(actual, anterior),
    };
  });

  categorias.sort((a, b) => b.total_actual - a.total_actual);

  return {
    ano_actual: anoActual,
    ano_anterior: anoAnterior,
    ingresos_actual: statsActual.total_ingresos_base,
    ingresos_anterior: statsAnterior.total_ingresos_base,
    ingresos_diff_pct,
    gastos_actual: statsActual.total_gastos_base,
    gastos_anterior: statsAnterior.total_gastos_base,
    gastos_diff_pct,
    neto_actual: statsActual.resultado_neto,
    neto_anterior: statsAnterior.resultado_neto,
    neto_diff_pct,
    trimestres,
    categorias,
  };
}

// Settings
export function getSettings(): BusinessSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  return {
    nombre_titular: map.nombre_titular || '',
    cif_titular: map.cif_titular || '',
    email_titular: map.email_titular || '',
    email_asesoria: map.email_asesoria || '',
    nombre_asesor: map.nombre_asesor || 'Asesoría / Gestoría',
    gemini_api_key: map.gemini_api_key || process.env.GEMINI_API_KEY || '',
    regimen_iva: map.regimen_iva || 'General (21%)',
    smtp_host: map.smtp_host || process.env.SMTP_HOST || '',
    smtp_port: map.smtp_port ? Number(map.smtp_port) : (process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587),
    smtp_user: map.smtp_user || process.env.SMTP_USER || '',
    smtp_pass: map.smtp_pass || process.env.SMTP_PASS || '',
    smtp_secure: map.smtp_secure === 'true' || process.env.SMTP_SECURE === 'true',
    telegram_bot_token: map.telegram_bot_token || process.env.TELEGRAM_BOT_TOKEN || '',
    telegram_chat_id: map.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || '',
    telegram_enabled: map.telegram_enabled === 'true' || process.env.TELEGRAM_ENABLED === 'true',
    imap_host: map.imap_host || process.env.IMAP_HOST || '',
    imap_port: map.imap_port ? Number(map.imap_port) : (process.env.IMAP_PORT ? Number(process.env.IMAP_PORT) : 993),
    imap_user: map.imap_user || process.env.IMAP_USER || '',
    imap_pass: map.imap_pass || process.env.IMAP_PASS || '',
    imap_secure: map.imap_secure === undefined ? true : (map.imap_secure === 'true' || process.env.IMAP_SECURE === 'true'),
    imap_folder: map.imap_folder || 'INBOX',
    imap_enabled: map.imap_enabled === 'true' || process.env.IMAP_ENABLED === 'true',
    verifactu_modo_estricto: map.verifactu_modo_estricto === 'true',
  };
}

export function saveSettings(settings: Partial<BusinessSettings>): BusinessSettings {
  const db = getDb();
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const SENSITIVE_KEYS = new Set(['gemini_api_key', 'smtp_pass', 'imap_pass', 'telegram_bot_token']);
  const ALLOWED_SETTINGS_KEYS = new Set([
    'nombre_titular', 'cif_titular', 'email_titular', 'email_asesoria', 'nombre_asesor',
    'gemini_api_key', 'regimen_iva',
    'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_secure',
    'telegram_bot_token', 'telegram_chat_id', 'telegram_enabled',
    'imap_host', 'imap_port', 'imap_user', 'imap_pass', 'imap_secure', 'imap_folder', 'imap_enabled',
    'verifactu_modo_estricto',
  ]);
  
  const tx = db.transaction((data: Record<string, any>) => {
    for (const [key, val] of Object.entries(data)) {
      if (!ALLOWED_SETTINGS_KEYS.has(key)) continue;
      if (val !== undefined) {
        const valStr = String(val);
        // Prevent overwriting stored secret if user submitted a masked value or empty placeholder
        if (SENSITIVE_KEYS.has(key) && (valStr.includes('•••') || valStr === '••••••••' || valStr === '')) {
          continue;
        }
        stmt.run(key, valStr);
      }
    }
  });

  tx(settings);
  return getSettings();
}

// Option 7: Gestoría Portal Magic Links
export function createPortalToken(params: {
  ano: number;
  trimestre: number;
  nombre_gestor?: string;
  pin_code?: string;
  dias_validez?: number;
}): PortalToken {
  const db = getDb();
  const token = crypto.randomBytes(16).toString('hex');
  
  let fechaExpiracion: string | null = null;
  if (params.dias_validez && params.dias_validez > 0) {
    const exp = new Date();
    exp.setDate(exp.getDate() + params.dias_validez);
    fechaExpiracion = exp.toISOString();
  }

  const stmt = db.prepare(`
    INSERT INTO portal_tokens (token, nombre_gestor, ano, trimestre, pin_code, fecha_expiracion, activo, visitas)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0)
  `);

  const info = stmt.run(
    token,
    params.nombre_gestor?.trim() || null,
    params.ano,
    params.trimestre,
    params.pin_code?.trim() || null,
    fechaExpiracion
  );

  return db.prepare('SELECT * FROM portal_tokens WHERE id = ?').get(info.lastInsertRowid) as PortalToken;
}

export function getPortalToken(token: string): PortalToken | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM portal_tokens WHERE token = ?').get(token) as PortalToken | undefined;
}

export function getAllPortalTokens(): PortalToken[] {
  const db = getDb();
  return db.prepare('SELECT * FROM portal_tokens ORDER BY creado_en DESC').all() as PortalToken[];
}

export function revokePortalToken(token: string): boolean {
  const db = getDb();
  const res = db.prepare('UPDATE portal_tokens SET activo = 0 WHERE token = ?').run(token);
  return res.changes > 0;
}

export function deletePortalToken(id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM portal_tokens WHERE id = ?').run(id);
  return res.changes > 0;
}

export function incrementPortalTokenVisits(token: string): void {
  const db = getDb();
  db.prepare('UPDATE portal_tokens SET visitas = visitas + 1 WHERE token = ?').run(token);
}

export function getInvoicePeriodByFilename(filename: string): { ano: number; trimestre: number } | null {
  const db = getDb();
  const cleanName = path.basename(filename);
  const row = db.prepare('SELECT ano, trimestre FROM invoices WHERE archivo_ruta LIKE ? LIMIT 1').get('%' + cleanName) as { ano: number; trimestre: number } | undefined;
  return row || null;
}

// ----------------------------------------------------
// Inbox Processed Emails Tracking & Healing
// ----------------------------------------------------

export function getProcessedInboxUids(folder: string): Set<number> {
  const db = getDb();
  try {
    const rows = db.prepare("SELECT uid FROM processed_inbox_emails WHERE folder = ? AND status != 'error'").all(folder) as { uid: number }[];
    return new Set(rows.map((r) => r.uid));
  } catch {
    return new Set();
  }
}

export function recordProcessedInboxEmail(params: {
  folder: string;
  uid: number;
  message_id?: string;
  subject?: string;
  status: 'imported' | 'duplicate' | 'no_invoice' | 'error';
  invoices_count?: number;
}): void {
  const db = getDb();
  try {
    db.prepare(`
      INSERT INTO processed_inbox_emails (folder, uid, message_id, subject, status, invoices_count)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(folder, uid) DO UPDATE SET
        status = excluded.status,
        invoices_count = excluded.invoices_count,
        processed_at = CURRENT_TIMESTAMP
    `).run(
      params.folder,
      params.uid,
      params.message_id || null,
      params.subject || null,
      params.status,
      params.invoices_count || 0
    );
  } catch (err) {
    console.error('Error al registrar email procesado en BD:', err);
  }
}

export function fixOrphanedUploadPaths(): number {
  const db = getDb();
  try {
    const invoicesWithUploads = db.prepare("SELECT * FROM invoices WHERE archivo_ruta LIKE '%uploads%'").all() as Invoice[];
    let fixed = 0;
    for (const inv of invoicesWithUploads) {
      if (!inv.archivo_ruta) continue;
      try {
        const newPath = organizeInvoiceFile(inv.archivo_ruta, {
          tipo: inv.tipo,
          ano: inv.ano,
          trimestre: inv.trimestre,
          emisor_nombre: inv.emisor_nombre,
          receptor_nombre: inv.receptor_nombre,
          fecha: inv.fecha,
          numero_factura: inv.numero_factura,
          archivo_ruta: inv.archivo_ruta,
        });
        if (newPath && newPath !== inv.archivo_ruta) {
          db.prepare('UPDATE invoices SET archivo_ruta = ? WHERE id = ?').run(newPath, inv.id);
          fixed++;
        }
      } catch (e) {
        console.error(`Error al arreglar ruta para factura ID ${inv.id}:`, e);
      }
    }
    return fixed;
  } catch (err) {
    console.error('Error en fixOrphanedUploadPaths:', err);
    return 0;
  }
}

export function updateConceptosFromItems(providedDb?: Database.Database): number {
  const db = providedDb || getDb();
  try {
    const isOmittedItem = (desc: string) => {
      if (!desc) return true;
      const n = desc.trim().toLowerCase();
      return n === 'producto / servicio' || /scrap\s*aevae/i.test(n) || /\baevae\b/i.test(n);
    };

    const rows = db.prepare(`
      SELECT invoice_id, descripcion
      FROM invoice_items
      WHERE descripcion IS NOT NULL AND TRIM(descripcion) != ''
      ORDER BY invoice_id ASC, id ASC
    `).all() as { invoice_id: number; descripcion: string }[];

    if (!rows || rows.length === 0) return 0;

    const itemsByInvoice = new Map<number, string[]>();
    for (const r of rows) {
      const desc = r.descripcion.trim();
      if (isOmittedItem(desc)) continue;
      if (!itemsByInvoice.has(r.invoice_id)) {
        itemsByInvoice.set(r.invoice_id, []);
      }
      const list = itemsByInvoice.get(r.invoice_id)!;
      if (!list.some((existing) => existing.toLowerCase() === desc.toLowerCase())) {
        list.push(desc);
      }
    }

    const updateStmt = db.prepare('UPDATE invoices SET concepto = ? WHERE id = ?');
    let updatedCount = 0;

    const updateMany = db.transaction(() => {
      for (const [invoiceId, productNames] of itemsByInvoice.entries()) {
        if (productNames.length === 0) continue;

        const inv = db.prepare('SELECT id, concepto FROM invoices WHERE id = ?').get(invoiceId) as { id: number; concepto: string } | undefined;
        if (!inv) continue;

        const currentConcepto = (inv.concepto || '').trim();
        const hasAevae = /scrap\s*aevae/i.test(currentConcepto) || /\baevae\b/i.test(currentConcepto);
        const isGeneric = !currentConcepto || 
          /^(compra de productos|compra de materiales|compra de insumos|compra de materias primas|compra de fertilizantes|compra de material|materiales agr[ií]colas|productos agr[ií]colas|compra \/ servicio|varios productos|factura de compra|gastos financieros \()/i.test(currentConcepto) ||
          currentConcepto.toLowerCase().startsWith('compra de') ||
          currentConcepto.toLowerCase().startsWith('servicios de suministro de agua') ||
          currentConcepto.toLowerCase().startsWith('entrega de agua');

        if (isGeneric || hasAevae) {
          const newConcepto = productNames.join(', ');
          if (newConcepto && newConcepto !== currentConcepto) {
            updateStmt.run(newConcepto, invoiceId);
            updatedCount++;
          }
        }
      }

      // Also clean any invoices that directly have AEVAE in their concepto
      const aevaeInvoices = db.prepare(`SELECT id, concepto FROM invoices WHERE concepto LIKE '%AEVAE%' OR concepto LIKE '%aevae%'`).all() as { id: number; concepto: string }[];
      for (const row of aevaeInvoices) {
        const cleaned = row.concepto
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && !isOmittedItem(s))
          .join(', ');
        if (cleaned && cleaned !== row.concepto) {
          updateStmt.run(cleaned, row.id);
          updatedCount++;
        }
      }
    });

    updateMany();
    return updatedCount;
  } catch (err) {
    console.error('Error al auto-actualizar conceptos desde items:', err);
    return 0;
  }
}



