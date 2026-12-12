import path from 'path';
import { getDb } from './connection';
import { getSettings } from './config';
import type { Invoice, InvoiceItem } from '../types';
import { getQuarterFromDate } from '../types';
import { organizeInvoiceFile, relocateInvoiceFile, deleteInvoiceFile } from '../storage';
import { deriveConceptoFromItems } from '../fiscal-domain';

// ----------------------------------------------------
// Invoice lifecycle hooks (breaks the db <-> verifactu cycle)
// ----------------------------------------------------

export interface InvoiceLifecycleHooks {
  onInvoiceCreated?: (invoice: Invoice) => void;
  onInvoiceUpdated?: (invoice: Invoice, previous?: Invoice) => void;
  onInvoiceDeleted?: (invoiceId: number, previous?: Invoice) => void;
}

type InvoiceLifecycleEvent = 'created' | 'updated' | 'deleted';

let invoiceLifecycleHooks: InvoiceLifecycleHooks | null = null;

/**
 * Registers process-wide invoice lifecycle hooks (wired in `src/instrumentation.ts`
 * via `installVeriFactuLifecycleHooks`). Passing `null` clears all hooks.
 */
export function registerInvoiceLifecycleHooks(hooks: InvoiceLifecycleHooks | null): void {
  invoiceLifecycleHooks = hooks;
}

/**
 * Single seam for post-write invoice side effects.
 * Persistence has zero dependency on VeriFactu; callers or instrumentation register hooks.
 */
function notifyInvoiceLifecycle(
  event: InvoiceLifecycleEvent,
  invoice: Invoice,
  previous?: Invoice
): void {
  const hooks = invoiceLifecycleHooks;
  if (!hooks) return;

  if (event === 'created') hooks.onInvoiceCreated?.(invoice);
  else if (event === 'updated') hooks.onInvoiceUpdated?.(invoice, previous);
  else hooks.onInvoiceDeleted?.(invoice.id, previous);
}

// ----------------------------------------------------
// Queries
// ----------------------------------------------------

export interface InvoiceFilters {
  tipo?: string;
  ano?: number;
  trimestre?: number;
  estado_pago?: string;
  informada?: string | number;
  impresa?: string | number;
  deducibilidad?: string;
  search?: string;
  ids?: number[];
  limit?: number;
  offset?: number;
}

/**
 * Single source of truth for invoice filtering. Used by both `getAllInvoices`
 * and `getInvoicesPaginated` so their results can never drift apart.
 */
export function buildInvoiceWhereClause(filters?: InvoiceFilters): { sql: string; params: any[] } {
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

  if (filters?.impresa !== undefined && filters.impresa !== 'todas') {
    const val = filters.impresa === '1' || filters.impresa === 1 || filters.impresa === 'si' ? 1 : 0;
    whereClause += val === 1 ? ' AND (impresa = 1)' : ' AND (impresa = 0 OR impresa IS NULL)';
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

  return { sql: whereClause, params };
}

export function getAllInvoices(filters?: InvoiceFilters): Invoice[] {
  const db = getDb();
  const { sql: whereClause, params } = buildInvoiceWhereClause(filters);

  let query = `SELECT * FROM invoices${whereClause} ORDER BY fecha DESC, id DESC`;

  if (filters?.limit && filters.limit > 0) {
    query += ' LIMIT ?';
    params.push(filters.limit);
    if (filters?.offset && filters.offset > 0) {
      query += ' OFFSET ?';
      params.push(filters.offset);
    }
  }

  return db.prepare(query).all(...params) as Invoice[];
}

export function getInvoicesPaginated(
  filters?: Parameters<typeof getAllInvoices>[0],
  page: number = 1,
  limit: number = 25
): { invoices: Invoice[]; total: number; page: number; totalPages: number } {
  const db = getDb();
  const { sql: whereClause, params } = buildInvoiceWhereClause(filters);

  const countRow = db.prepare(`SELECT count(*) as total FROM invoices${whereClause}`).get(...params) as { total: number };
  const total = countRow ? countRow.total : 0;
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(100, limit));
  const offset = (safePage - 1) * safeLimit;

  const dataQuery = `SELECT * FROM invoices${whereClause} ORDER BY fecha DESC, id DESC LIMIT ? OFFSET ?`;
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

// ----------------------------------------------------
// Mutations
// ----------------------------------------------------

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

  const concepto = deriveConceptoFromItems(data.concepto || '', data.items) || (data.concepto || '').trim();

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

  const created = getInvoiceById(invoiceId)!;
  notifyInvoiceLifecycle('created', created);

  // Re-read: the production hook may have sealed the invoice with VeriFactu.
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
      impresa = COALESCE(?, impresa),
      fecha_impresa = CASE WHEN ? = 1 THEN COALESCE(?, fecha_impresa) WHEN ? = 0 THEN NULL ELSE fecha_impresa END,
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
    data.impresa !== undefined ? (data.impresa ? 1 : 0) : null,
    data.impresa !== undefined ? (data.impresa ? 1 : 0) : null,
    data.fecha_impresa !== undefined ? data.fecha_impresa : (data.impresa ? new Date().toISOString().split('T')[0] : null),
    data.impresa !== undefined ? (data.impresa ? 1 : 0) : null,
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

  const updated = getInvoiceById(id);
  if (updated) {
    notifyInvoiceLifecycle('updated', updated, current);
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
  if (result.changes > 0) {
    notifyInvoiceLifecycle('deleted', invoice);
  }

  return result.changes > 0;
}

// ----------------------------------------------------
// Batch status updates
// ----------------------------------------------------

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

export function batchMarkInvoicesPrinted(ids: number[], impresa: boolean = true): number {
  if (!ids || ids.length === 0) return 0;
  const db = getDb();
  const safeIds = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
  if (safeIds.length === 0) return 0;
  const placeholders = safeIds.map(() => '?').join(',');
  const stmt = db.prepare(`
    UPDATE invoices SET
      impresa = ?,
      fecha_impresa = ?
    WHERE id IN (${placeholders})
  `);
  const now = impresa ? new Date().toISOString().split('T')[0] : null;
  const result = stmt.run(impresa ? 1 : 0, now, ...safeIds);
  return result.changes;
}

export function markQuarterInvoicesPrinted(ano: number, trimestre: number, impresa: boolean = true): number {
  const db = getDb();
  let sql = 'UPDATE invoices SET impresa = ?, fecha_impresa = ? WHERE ano = ?';
  const params: any[] = [impresa ? 1 : 0, impresa ? new Date().toISOString().split('T')[0] : null, ano];
  if (trimestre > 0) {
    sql += ' AND trimestre = ?';
    params.push(trimestre);
  }
  const result = db.prepare(sql).run(...params);
  return result.changes;
}

// ----------------------------------------------------
// Search helpers
// ----------------------------------------------------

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

// Full-Text Search inside PDFs and raw OCR text (FTS5 + LIKE fallback)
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

// ----------------------------------------------------
// Portal file lookup
// ----------------------------------------------------

export function getInvoicePeriodByFilename(filename: string): { ano: number; trimestre: number } | null {
  const db = getDb();
  const cleanName = path.basename(filename);
  const row = db.prepare('SELECT ano, trimestre FROM invoices WHERE archivo_ruta LIKE ? LIMIT 1').get('%' + cleanName) as { ano: number; trimestre: number } | undefined;
  return row || null;
}
