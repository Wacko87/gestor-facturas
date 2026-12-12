import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import type { Invoice } from '../src/lib/types';
import type { ExtractedInvoiceData } from '../src/lib/ai';

// Node's native TypeScript stripping requires explicit extensions for relative
// ESM specifiers, while the app (and tsc with moduleResolution=bundler) uses
// extensionless imports. This resolver bridges the two so the tests can load
// the real src/lib/db modules without touching any production import.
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

// Imported after the hook registration so `src/lib/db` loads as-is.
const dbApi = await import('../src/lib/db/index');

type NewInvoice = Omit<Invoice, 'id' | 'creado_en'>;

function makeInvoice(overrides: Partial<NewInvoice> = {}): NewInvoice {
  const base: NewInvoice = {
    tipo: 'recibida',
    numero_factura: 'F-2026-001',
    fecha: '2026-02-10',
    fecha_vencimiento: '2026-03-10',
    trimestre: 1,
    ano: 2026,
    emisor_nombre: 'Proveedor Industrial SL',
    emisor_cif: 'B12345678',
    receptor_nombre: 'Gestor Facturas SL',
    receptor_cif: 'A87654321',
    concepto: 'Compra de materiales',
    categoria: 'General',
    base_imponible: 100,
    tipo_iva: 21,
    cuota_iva: 21,
    tipo_irpf: 0,
    cuota_irpf: 0,
    total: 121,
    metodo_pago: 'Transferencia',
    estado_pago: 'pendiente',
    informada_asesoria: 0,
    deducibilidad: 'total',
  };
  return { ...base, ...overrides } as NewInvoice;
}

function makeOcrData(overrides: Partial<ExtractedInvoiceData> = {}): ExtractedInvoiceData {
  return {
    tipo: 'recibida',
    numero_factura: 'F-OCR-1',
    fecha: '2026-01-15',
    emisor_nombre: 'Suministros OCR SL',
    emisor_cif: 'B00000001',
    concepto: 'Material de oficina',
    categoria: 'General',
    base_imponible: 50,
    tipo_iva: 21,
    cuota_iva: 10.5,
    tipo_irpf: 0,
    cuota_irpf: 0,
    total: 60.5,
    metodo_pago: 'Tarjeta',
    deducibilidad: 'total',
    motivo_deducibilidad: '',
    items: [],
    ...overrides,
  };
}

let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  dbApi.registerInvoiceLifecycleHooks(null);
  dbApi.setDbForTesting(db);
});

afterEach(() => {
  dbApi.registerInvoiceLifecycleHooks(null);
  dbApi.setDbForTesting(null);
  db.close();
});

test('initSchema is idempotent and creates invoices, ocr_cache and the FTS5 table', () => {
  // setDbForTesting already ran initSchema once; running it again must not throw.
  dbApi.initSchema(db);
  dbApi.initSchema(db);

  const tables = (db
    .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
    .all() as { name: string }[]).map((row) => row.name);

  for (const expected of [
    'invoices',
    'invoice_items',
    'settings',
    'portal_tokens',
    'processed_inbox_emails',
    'ocr_cache',
    'background_jobs',
    'invoices_fts',
  ]) {
    assert.ok(tables.includes(expected), `missing table: ${expected}`);
  }

  // FTS5 table is usable and accent-insensitive.
  db.prepare(
    'INSERT INTO invoices_fts (invoice_id, emisor, receptor, numero, concepto, items, ocr_content) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run('999', 'Ferretería', 'Cliente', 'FTS-1', 'Tornillería', 'tornillos', 'texto ocr');
  const ftsRow = db
    .prepare("SELECT invoice_id FROM invoices_fts WHERE invoices_fts MATCH 'tornilleria*'")
    .get() as { invoice_id: string } | undefined;
  assert.equal(ftsRow?.invoice_id, '999');
});

test('schema initializes on a fresh connection not registered through the seam', () => {
  const fresh = new Database(':memory:');
  try {
    dbApi.initSchema(fresh);
    const ocrTable = fresh
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ocr_cache'")
      .get() as { name: string } | undefined;
    assert.equal(ocrTable?.name, 'ocr_cache');
  } finally {
    fresh.close();
  }
});

test('invoice CRUD round-trips through createInvoice/getInvoiceById/updateInvoice/deleteInvoice', () => {
  const created = dbApi.createInvoice(makeInvoice());
  assert.ok(created.id > 0);
  assert.equal(created.ano, 2026);
  assert.equal(created.trimestre, 1);
  const hashRow = db
    .prepare('SELECT hash_duplicado FROM invoices WHERE id = ?')
    .get(created.id) as { hash_duplicado: string };
  assert.equal(hashRow.hash_duplicado, 'B12345678_F-2026-001');

  const fetched = dbApi.getInvoiceById(created.id);
  assert.ok(fetched);
  assert.equal(fetched?.numero_factura, 'F-2026-001');
  assert.deepEqual(fetched?.items, []);

  const updated = dbApi.updateInvoice(created.id, { total: 130, concepto: 'Materiales actualizados' });
  assert.equal(updated?.total, 130);
  assert.equal(updated?.concepto, 'Materiales actualizados');
  assert.equal(updated?.numero_factura, 'F-2026-001');

  // The FTS index follows updates.
  const ftsRow = db
    .prepare("SELECT invoice_id FROM invoices_fts WHERE invoices_fts MATCH 'actualizados*'")
    .get() as { invoice_id: string } | undefined;
  assert.equal(ftsRow?.invoice_id, String(created.id));

  assert.equal(dbApi.deleteInvoice(created.id), true);
  assert.equal(dbApi.getInvoiceById(created.id), undefined);
  assert.equal(dbApi.deleteInvoice(created.id), false);
});

test('getAllInvoices and getInvoicesPaginated share the same filter builder', () => {
  dbApi.createInvoice(makeInvoice({ numero_factura: 'A-1', fecha: '2026-01-05', total: 121 }));
  dbApi.createInvoice(makeInvoice({ numero_factura: 'A-2', fecha: '2026-02-05', total: 242, emisor_nombre: 'Otro Proveedor SL', emisor_cif: 'B99999999' }));
  dbApi.createInvoice(makeInvoice({ numero_factura: 'A-3', fecha: '2025-11-05', total: 60, fecha_vencimiento: '2025-12-05' }));
  dbApi.createInvoice(makeInvoice({ tipo: 'emitida', numero_factura: 'V-1', fecha: '2026-03-01', emisor_nombre: 'Gestor Facturas SL', emisor_cif: 'A87654321', receptor_nombre: 'Cliente SL', receptor_cif: 'B55555555', total: 500 }));

  const filters = { ano: 2026, tipo: 'recibida', search: 'Proveedor' };
  const all = dbApi.getAllInvoices(filters);
  const paged = dbApi.getInvoicesPaginated(filters, 1, 100);

  assert.equal(all.length, 2);
  assert.equal(paged.total, all.length);
  assert.deepEqual(paged.invoices.map((i) => i.id), all.map((i) => i.id));

  // Ordering and advanced filters stay identical too.
  const ids = all.map((i) => i.id);
  assert.deepEqual(
    dbApi.getAllInvoices({ ids }).map((i) => i.id),
    dbApi.getInvoicesPaginated({ ids }, 1, 100).invoices.map((i) => i.id)
  );
  assert.deepEqual(
    dbApi.getAllInvoices({ informada: 'no' }).length,
    dbApi.getInvoicesPaginated({ informada: 'no' }, 1, 100).total
  );
});

test('checkDuplicateInvoice detects exact duplicates and amount-only matches', () => {
  const original = dbApi.createInvoice(makeInvoice({ numero_factura: 'DUP-1', total: 121 }));

  const exact = dbApi.checkDuplicateInvoice('b12345678', 'dup-1', 121);
  assert.equal(exact.isDuplicate, true);
  assert.equal(exact.duplicate?.id, original.id);

  const excluded = dbApi.checkDuplicateInvoice('B12345678', 'DUP-1', 121, original.id);
  assert.equal(excluded.isDuplicate, false);

  const similar = dbApi.checkDuplicateInvoice('B12345678', 'DUP-2', 121);
  assert.equal(similar.isDuplicate, false);
  assert.equal(similar.isSimilar, true);

  const clean = dbApi.checkDuplicateInvoice('B12345678', 'DUP-3', 999);
  assert.equal(clean.isDuplicate, false);
  assert.equal(clean.isSimilar, false);

  assert.deepEqual(dbApi.checkDuplicateInvoice('', 'DUP-1', 121), { isDuplicate: false });
});

test('OCR cache stores and retrieves extracted invoice data', () => {
  assert.equal(dbApi.getCachedOcr('missing-hash'), null);

  const payload = makeOcrData({ numero_factura: 'F-OCR-42', total: 99.99 });
  dbApi.saveCachedOcr('file-hash-42', payload);

  const cached = dbApi.getCachedOcr('file-hash-42');
  assert.deepEqual(cached, payload);

  // Saving again replaces the payload.
  dbApi.saveCachedOcr('file-hash-42', makeOcrData({ numero_factura: 'F-OCR-43' }));
  assert.equal(dbApi.getCachedOcr('file-hash-42')?.numero_factura, 'F-OCR-43');

  // Legacy initializer remains a safe no-op.
  dbApi.initOcrCacheTable();
});

test('registerInvoiceLifecycleHooks fires created/updated/deleted without importing verifactu', () => {
  const events: string[] = [];
  dbApi.registerInvoiceLifecycleHooks({
    onInvoiceCreated: (invoice) => events.push(`created:${invoice.numero_factura}`),
    onInvoiceUpdated: (invoice) => events.push(`updated:${invoice.concepto}`),
    onInvoiceDeleted: (invoiceId) => events.push(`deleted:${invoiceId}`),
  });

  const invoice = dbApi.createInvoice(
    makeInvoice({ tipo: 'emitida', numero_factura: 'V-HOOK-1', concepto: 'Servicios', total: 200 })
  );
  assert.equal(events.length, 1);
  assert.equal(events[0], 'created:V-HOOK-1');

  // No VeriFactu sealing happened: the injected test database never reaches verifactu.ts.
  assert.ok(!invoice.verifactu_hash);

  const updated = dbApi.updateInvoice(invoice.id, { concepto: 'Servicios revisados' });
  assert.equal(updated?.concepto, 'Servicios revisados');
  assert.equal(events[1], 'updated:Servicios revisados');

  dbApi.deleteInvoice(invoice.id);
  assert.equal(events[2], `deleted:${invoice.id}`);
  assert.deepEqual(events, ['created:V-HOOK-1', 'updated:Servicios revisados', `deleted:${invoice.id}`]);

  // Removing the hooks disables them completely on a test database.
  dbApi.registerInvoiceLifecycleHooks(null);
  dbApi.createInvoice(makeInvoice({ numero_factura: 'V-HOOK-2' }));
  assert.equal(events.length, 3);
});

test('settings can be saved and read back', () => {
  const defaults = dbApi.getSettings();
  assert.equal(defaults.nombre_titular, '');
  assert.equal(defaults.regimen_iva, 'General (21%)');
  assert.equal(defaults.imap_secure, true);

  const saved = dbApi.saveSettings({
    nombre_titular: 'ACME Autónomo SL',
    cif_titular: 'B99999999',
    email_asesoria: 'asesoria@example.com',
    smtp_port: 2525,
    imap_secure: false,
    verifactu_modo_estricto: true,
  });

  assert.equal(saved.nombre_titular, 'ACME Autónomo SL');
  assert.equal(saved.cif_titular, 'B99999999');
  assert.equal(saved.email_asesoria, 'asesoria@example.com');
  assert.equal(saved.smtp_port, 2525);
  assert.equal(saved.imap_secure, false);
  assert.equal(saved.verifactu_modo_estricto, true);
  assert.equal(dbApi.getSettings().nombre_titular, 'ACME Autónomo SL');

  // Unknown keys are ignored.
  dbApi.saveSettings({ not_a_real_setting: 'x' } as any);
  assert.equal((dbApi.getSettings() as any).not_a_real_setting, undefined);
});

test('portal token CRUD tracks visits and revocation', () => {
  assert.deepEqual(dbApi.getAllPortalTokens(), []);

  const token = dbApi.createPortalToken({
    ano: 2026,
    trimestre: 2,
    nombre_gestor: 'Gestoría Pérez',
    pin_code: '4321',
    dias_validez: 30,
  });

  assert.ok(token.id > 0);
  assert.equal(token.token.length, 32);
  assert.equal(token.activo, 1);
  assert.equal(token.visitas, 0);
  assert.ok(token.fecha_expiracion);

  const found = dbApi.getPortalToken(token.token);
  assert.equal(found?.nombre_gestor, 'Gestoría Pérez');
  assert.equal(found?.pin_code, '4321');

  dbApi.incrementPortalTokenVisits(token.token);
  dbApi.incrementPortalTokenVisits(token.token);
  assert.equal(dbApi.getPortalToken(token.token)?.visitas, 2);

  assert.equal(dbApi.getAllPortalTokens().length, 1);
  assert.equal(dbApi.revokePortalToken(token.token), true);
  assert.equal(dbApi.getPortalToken(token.token)?.activo, 0);

  assert.equal(dbApi.deletePortalToken(token.id), true);
  assert.equal(dbApi.getPortalToken(token.token), undefined);
});
