import crypto from 'crypto';
import { getDb } from './db';
import type { Invoice } from './types';

export const VERIFACTU_GENESIS_HASH = '0'.repeat(64);

export interface VeriFactuHashParams {
  emisor_cif: string;
  numero_factura: string;
  fecha: string;
  tipo_factura?: 'F1' | 'R1'; // F1 = Factura completa estándar, R1 = Factura rectificativa
  cuota_iva: number;
  total: number;
  prev_hash: string;
  timestamp_iso: string;
}

/**
 * Calcula la huella digital criptográfica SHA-256 de una factura expedida
 * según los lineamientos técnicos del RD 1007/2023 (Reglamento VeriFactu / Ley Antifraude).
 */
export function computeVeriFactuHash(params: VeriFactuHashParams): string {
  const cleanCif = (params.emisor_cif || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cleanNum = (params.numero_factura || '').trim().toUpperCase();
  const tipo = params.tipo_factura || 'F1';
  const cuota = (params.cuota_iva || 0).toFixed(2);
  const total = (params.total || 0).toFixed(2);
  const prev = (params.prev_hash || VERIFACTU_GENESIS_HASH).trim().toUpperCase();
  const timestamp = params.timestamp_iso || new Date().toISOString();

  // Cadena canónica reglamentaria delimitada por barras verticales
  const canonicalString = [
    cleanCif,
    cleanNum,
    params.fecha,
    tipo,
    cuota,
    total,
    prev,
    timestamp,
  ].join('|');

  return crypto.createHash('sha256').update(canonicalString, 'utf8').digest('hex').toUpperCase();
}

/**
 * Genera la URL canónica del código QR oficial para el cotejo de la factura
 * ante el servicio de verificación tributaria de la Agencia Estatal de Administración Tributaria (AEAT).
 */
export function generateAeatQrUrl(params: {
  emisor_cif: string;
  numero_factura: string;
  fecha: string; // YYYY-MM-DD
  total: number;
  hash: string;
}): string {
  const cleanCif = (params.emisor_cif || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cleanNum = (params.numero_factura || '').trim();
  // Formato de fecha para el QR de la AEAT: DD-MM-YYYY
  const parts = params.fecha.split('-');
  const formattedDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : params.fecha;
  const formattedTotal = (params.total || 0).toFixed(2);
  const shortHash = (params.hash || '').slice(0, 8).toUpperCase();

  const baseUrl = 'https://sede.agenciatributaria.gob.es/Sede/procedimientos/verifactu.html';
  const queryParams = new URLSearchParams({
    nif: cleanCif,
    numserie: cleanNum,
    fecha: formattedDate,
    importe: formattedTotal,
    huella: shortHash,
  });

  return `${baseUrl}?${queryParams.toString()}`;
}

/**
 * Obtiene la huella criptográfica de la última factura expedida y sellada
 * para mantener la cadena inalterable de bloques de facturación.
 */
export function getLastVeriFactuHash(): string {
  const db = getDb();
  const lastInvoice = db.prepare(`
    SELECT verifactu_hash 
    FROM invoices 
    WHERE tipo = 'emitida' 
      AND verifactu_estado IN ('expedida', 'rectificada')
      AND verifactu_hash IS NOT NULL 
    ORDER BY id DESC 
    LIMIT 1
  `).get() as { verifactu_hash: string } | undefined;

  return lastInvoice?.verifactu_hash || VERIFACTU_GENESIS_HASH;
}

/**
 * Sella formalmente una factura de ingresos expedida, calculando su huella encadenada
 * y código QR VeriFactu. A partir de este momento la factura pasa a ser inmutable.
 * Ejecutado en transacción inmediata exclusiva (BEGIN IMMEDIATE) para evitar bifurcaciones
 * de la cadena bajo peticiones concurrentes.
 */
export function sealInvoiceWithVeriFactu(invoiceId: number): Invoice | undefined {
  const db = getDb();

  const sealTx = db.transaction(() => {
    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as Invoice | undefined;

    if (!invoice || invoice.tipo !== 'emitida') {
      return invoice;
    }

    // Si ya estaba expedida y con hash, no volver a sellar para no romper la cadena
    if (invoice.verifactu_hash && invoice.verifactu_estado === 'expedida') {
      return invoice;
    }

    const prevHash = getLastVeriFactuHash();
    const timestamp = new Date().toISOString();
    const tipoDoc = invoice.es_rectificativa ? 'R1' : 'F1';

    const hash = computeVeriFactuHash({
      emisor_cif: invoice.emisor_cif,
      numero_factura: invoice.numero_factura,
      fecha: invoice.fecha,
      tipo_factura: tipoDoc,
      cuota_iva: invoice.cuota_iva,
      total: invoice.total,
      prev_hash: prevHash,
      timestamp_iso: timestamp,
    });

    const qrUrl = generateAeatQrUrl({
      emisor_cif: invoice.emisor_cif,
      numero_factura: invoice.numero_factura,
      fecha: invoice.fecha,
      total: invoice.total,
      hash,
    });

    db.prepare(`
      UPDATE invoices
      SET verifactu_estado = 'expedida',
          verifactu_hash = ?,
          verifactu_prev_hash = ?,
          verifactu_timestamp = ?,
          verifactu_qr_url = ?
      WHERE id = ?
    `).run(hash, prevHash, timestamp, qrUrl, invoiceId);

    return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as Invoice | undefined;
  });

  return sealTx.immediate();
}

/**
 * Audita la integridad matemática de toda la cadena de facturación VeriFactu histórica.
 * Comprueba que ninguna factura haya sido borrada, inyectada o alterada en base de datos.
 */
export function verifyLedgerIntegrity(): {
  isValid: boolean;
  totalVerified: number;
  brokenInvoiceId?: number;
  reason?: string;
} {
  const db = getDb();
  const invoices = db.prepare(`
    SELECT * 
    FROM invoices 
    WHERE tipo = 'emitida' 
      AND verifactu_estado IN ('expedida', 'rectificada')
    ORDER BY id ASC
  `).all() as Invoice[];

  if (invoices.length === 0) {
    return { isValid: true, totalVerified: 0 };
  }

  let expectedPrevHash = VERIFACTU_GENESIS_HASH;

  for (let i = 0; i < invoices.length; i++) {
    const inv = invoices[i];

    // 1. Comprobar que el hash previo apunta al hash esperado
    if (inv.verifactu_prev_hash !== expectedPrevHash) {
      return {
        isValid: false,
        totalVerified: i,
        brokenInvoiceId: inv.id,
        reason: `Ruptura en factura ID ${inv.id} (${inv.numero_factura}): prev_hash esperado '${expectedPrevHash.slice(0, 12)}...', encontrado '${(inv.verifactu_prev_hash || '').slice(0, 12)}...'`,
      };
    }

    // 2. Recomputar el hash localmente
    const computed = computeVeriFactuHash({
      emisor_cif: inv.emisor_cif,
      numero_factura: inv.numero_factura,
      fecha: inv.fecha,
      tipo_factura: inv.es_rectificativa ? 'R1' : 'F1',
      cuota_iva: inv.cuota_iva,
      total: inv.total,
      prev_hash: inv.verifactu_prev_hash || VERIFACTU_GENESIS_HASH,
      timestamp_iso: inv.verifactu_timestamp || '',
    });

    if (computed !== inv.verifactu_hash) {
      return {
        isValid: false,
        totalVerified: i,
        brokenInvoiceId: inv.id,
        reason: `Alteración de datos detectada en factura ID ${inv.id} (${inv.numero_factura}): el hash recalculado no coincide con el registro sellado.`,
      };
    }

    expectedPrevHash = inv.verifactu_hash;
  }

  return { isValid: true, totalVerified: invoices.length };
}

/**
 * Reencadena las huellas criptográficas de todas las facturas emitidas
 * tras una eliminación o modificación cuando el modo estricto no está activado.
 */
export function rechainVeriFactuLedger(): void {
  const db = getDb();
  const tx = db.transaction(() => {
    const invoices = db.prepare(`
      SELECT * FROM invoices 
      WHERE tipo = 'emitida' 
        AND verifactu_estado IN ('expedida', 'rectificada')
      ORDER BY id ASC
    `).all() as Invoice[];

    let prevHash = VERIFACTU_GENESIS_HASH;
    const updateStmt = db.prepare(`
      UPDATE invoices SET
        verifactu_prev_hash = ?,
        verifactu_hash = ?,
        verifactu_qr_url = ?
      WHERE id = ?
    `);

    for (const inv of invoices) {
      const timestamp = inv.verifactu_timestamp || new Date().toISOString();
      const tipoDoc = inv.es_rectificativa ? 'R1' : 'F1';
      const hash = computeVeriFactuHash({
        emisor_cif: inv.emisor_cif,
        numero_factura: inv.numero_factura,
        fecha: inv.fecha,
        tipo_factura: tipoDoc,
        cuota_iva: inv.cuota_iva,
        total: inv.total,
        prev_hash: prevHash,
        timestamp_iso: timestamp,
      });

      const qrUrl = generateAeatQrUrl({
        emisor_cif: inv.emisor_cif,
        numero_factura: inv.numero_factura,
        fecha: inv.fecha,
        total: inv.total,
        hash,
      });

      updateStmt.run(prevHash, hash, qrUrl, inv.id);
      prevHash = hash;
    }
  });

  tx();
}
