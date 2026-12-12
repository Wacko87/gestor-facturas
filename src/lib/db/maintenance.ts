import type Database from 'better-sqlite3';
import { getDb } from './connection';
import type { Invoice } from '../types';
import { organizeInvoiceFile } from '../storage';
import {
  isOmittedProductDescription,
  filterOmittedConceptoText,
  isGenericConceptoText,
} from '../fiscal-domain';

// ----------------------------------------------------
// Data healing helpers (explicitly invoked, never on getDb())
// ----------------------------------------------------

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
      if (isOmittedProductDescription(desc)) continue;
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

        if (isGenericConceptoText(currentConcepto) || hasAevae) {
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
        const cleaned = filterOmittedConceptoText(row.concepto);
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

// ----------------------------------------------------
// Explicit startup maintenance
// ----------------------------------------------------

export interface StartupMaintenanceOptions {
  /** Recover background jobs left "running" by a previous process. Default: true. */
  recoverStalledJobs?: boolean;
  /** Re-point invoices still living under legacy `uploads/` paths. Default: true. */
  fixUploadPaths?: boolean;
  /** Replace generic conceptos with their product line names. Default: true. */
  updateConceptos?: boolean;
}

export interface StartupMaintenanceResult {
  recoveredJobs: number;
  fixedUploadPaths: number;
  updatedConceptos: number;
}

function recoverStalledQueueJobs(): number {
  // Lazy, guarded require: keeps db free of a hard dependency on the queue module
  // (and therefore free of a db <-> queue import cycle) while preserving the
  // historical boot behaviour when callers explicitly ask for it.
  if (typeof require !== 'function') return 0;
  try {
    const { recoverStalledJobs } = require('../queue') as typeof import('../queue');
    return recoverStalledJobs(true);
  } catch (err) {
    console.warn('Aviso: no se pudo recuperar la cola de trabajos en el arranque:', err);
    return 0;
  }
}

/**
 * Runs the one-off healing tasks that used to live inside `getDb()`.
 * Never called implicitly: the app (or a script/test) must invoke it.
 */
export function runStartupMaintenance(options: StartupMaintenanceOptions = {}): StartupMaintenanceResult {
  const recoverJobs = options.recoverStalledJobs ?? true;
  const healUploadPaths = options.fixUploadPaths ?? true;
  const healConceptos = options.updateConceptos ?? true;

  const db = getDb();
  const result: StartupMaintenanceResult = {
    recoveredJobs: 0,
    fixedUploadPaths: 0,
    updatedConceptos: 0,
  };

  if (recoverJobs) {
    result.recoveredJobs = recoverStalledQueueJobs();
  }

  if (healUploadPaths) {
    try {
      result.fixedUploadPaths = fixOrphanedUploadPaths();
    } catch (err) {
      console.error('Error al auto-reparar rutas de facturas:', err);
    }
  }

  if (healConceptos) {
    try {
      result.updatedConceptos = updateConceptosFromItems(db);
    } catch (err) {
      console.error('Error al auto-actualizar conceptos desde items:', err);
    }
  }

  return result;
}
