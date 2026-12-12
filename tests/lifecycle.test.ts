import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
    const hasExtension = /\.[mc]?[jt]sx?$/.test(specifier);
    if (isRelative && !hasExtension && context.parentURL) {
      const base = new URL(specifier, context.parentURL);
      for (const suffix of ['.ts', '.tsx', '/index.ts']) {
        const candidate = new URL(base.href + suffix);
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { setDbForTesting } = await import('../src/lib/db/connection');
const { initSchema } = await import('../src/lib/db/schema');
const { createInvoice, getInvoiceById, registerInvoiceLifecycleHooks } = await import('../src/lib/db/invoices');
const { installVeriFactuLifecycleHooks } = await import('../src/lib/invoice-lifecycle');

let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  initSchema(db);
  setDbForTesting(db);
});

afterEach(() => {
  registerInvoiceLifecycleHooks(null);
  setDbForTesting(null);
  db.close();
});

test('installVeriFactuLifecycleHooks seals issued invoices without db->verifactu cycle', () => {
  installVeriFactuLifecycleHooks();

  const created = createInvoice({
    tipo: 'emitida',
    numero_factura: 'VF-2026-001',
    fecha: '2026-12-12',
    trimestre: 4,
    ano: 2026,
    emisor_nombre: 'Mi Empresa SL',
    emisor_cif: 'B12345678',
    concepto: 'Consultoría',
    categoria: 'Servicios',
    base_imponible: 1000,
    tipo_iva: 21,
    cuota_iva: 210,
    tipo_irpf: 0,
    cuota_irpf: 0,
    total: 1210,
    deducibilidad: 'total',
    metodo_pago: 'Transferencia',
    estado_pago: 'pendiente',
    informada_asesoria: 0,
    impresa: 0,
    archivo_ruta: '',
    ocr_raw: '',
  });

  const sealed = getInvoiceById(created.id);
  assert.ok(sealed);
  assert.ok(sealed.verifactu_hash && sealed.verifactu_hash.length === 64);
  assert.equal(sealed.verifactu_estado, 'expedida');
});
