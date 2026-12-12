import { registerHooks } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import type { Invoice } from '../src/lib/types';

// Same lightweight resolver used by tests/db.test.ts and tests/ingestion.test.ts:
// Node's native TypeScript stripping needs explicit extensions, while src/ uses
// extensionless imports.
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

// Imported after the hook registration so the real src/lib modules load as-is.
const dbApi = await import('../src/lib/db/index');
const storage = await import('../src/lib/storage');
const exportPackage = await import('../src/lib/export-package');

// Isolated sandbox that replaces the real storage/ and uploads/ directories for
// the whole file. Cleaned up once in after().
const sandboxRoot = mkdtempSync(path.join(os.tmpdir(), 'gestor-facturas-storage-'));
const storageRoot = path.join(sandboxRoot, 'storage');
const uploadsRoot = path.join(sandboxRoot, 'uploads');
mkdirSync(storageRoot, { recursive: true });
mkdirSync(uploadsRoot, { recursive: true });

after(() => {
  delete process.env.STORAGE_PATH;
  delete process.env.UPLOADS_PATH;
  rmSync(sandboxRoot, { recursive: true, force: true });
});

type NewInvoice = Omit<Invoice, 'id' | 'creado_en'>;

function makeInvoice(overrides: Partial<NewInvoice> = {}): NewInvoice {
  const base: NewInvoice = {
    tipo: 'recibida',
    numero_factura: 'F-TEST-1',
    fecha: '2026-02-10',
    fecha_vencimiento: '2026-03-10',
    trimestre: 1,
    ano: 2026,
    emisor_nombre: 'Proveedor Zip SL',
    emisor_cif: 'B12345678',
    receptor_nombre: 'Titular SL',
    receptor_cif: 'A87654321',
    concepto: 'Material de oficina',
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
  return { ...base, ...overrides };
}

let db: Database.Database;

beforeEach(() => {
  process.env.STORAGE_PATH = storageRoot;
  process.env.UPLOADS_PATH = uploadsRoot;
  db = new Database(':memory:');
  dbApi.registerInvoiceLifecycleHooks(null);
  dbApi.setDbForTesting(db);
});

afterEach(() => {
  dbApi.registerInvoiceLifecycleHooks(null);
  dbApi.setDbForTesting(null);
  db.close();
});

test('getStorageRoot/getUploadsRoot honor the environment overrides', () => {
  assert.equal(storage.getStorageRoot(), storageRoot);
  assert.equal(storage.getUploadsRoot(), uploadsRoot);
  assert.deepEqual(storage.getAllowedInvoiceRoots(), [storageRoot, uploadsRoot]);
});

test('resolveInvoiceFilePath resolves files inside storage/ and uploads/', () => {
  const storageFile = path.join(storageRoot, '2026', '1T', '01_Emitidas_Ingresos', 'Cliente', 'factura.pdf');
  mkdirSync(path.dirname(storageFile), { recursive: true });
  writeFileSync(storageFile, '%PDF-1.7 storage');

  const uploadFile = path.join(uploadsRoot, 'entrante.png');
  writeFileSync(uploadFile, 'png-bytes');

  // Absolute paths, cwd-relative paths and legacy storage/uploads prefixes.
  assert.equal(storage.resolveInvoiceFilePath(storageFile), storageFile);
  assert.equal(storage.resolveInvoiceFilePath(path.join('storage', '2026', '1T', '01_Emitidas_Ingresos', 'Cliente', 'factura.pdf')), storageFile);
  assert.equal(storage.resolveInvoiceFilePath(uploadFile), uploadFile);
  assert.equal(storage.resolveInvoiceFilePath(path.join('uploads', 'entrante.png')), uploadFile);

  // Basename fallback only looks at the root, exactly like the legacy routes.
  const looseFile = path.join(storageRoot, 'suelto.pdf');
  writeFileSync(looseFile, '%PDF-1.7 loose');
  assert.equal(
    storage.resolveInvoiceFilePath(path.join('storage', 'otra', 'carpeta', 'suelto.pdf')),
    looseFile
  );
  assert.equal(storage.resolveInvoiceFilePath(''), null);
  assert.equal(storage.resolveInvoiceFilePath(undefined), null);
});

test('resolveInvoiceFilePath rejects ../ traversal and symlink escapes', () => {
  const outsideFile = path.join(sandboxRoot, 'outside.pdf');
  writeFileSync(outsideFile, 'outside');

  assert.equal(storage.resolveInvoiceFilePath('../../etc/passwd'), null);
  assert.equal(storage.resolveInvoiceFilePath(path.join('..', '..', 'etc', 'passwd')), null);
  assert.equal(storage.resolveInvoiceFilePath(outsideFile), null);
  assert.equal(storage.isAllowedInvoiceFilePath(outsideFile), false);

  const escapeLink = path.join(storageRoot, 'escape.pdf');
  symlinkSync(outsideFile, escapeLink);
  assert.equal(storage.resolveInvoiceFilePath(escapeLink), null, 'symlinks pointing outside the sandbox are rejected');
  assert.equal(storage.isAllowedInvoiceFilePath(escapeLink), false);
});

test('organizeInvoiceFile moves files inside the configured STORAGE_PATH', () => {
  const source = path.join(uploadsRoot, 'incoming-org.pdf');
  writeFileSync(source, '%PDF-1.7 incoming');

  const returned = storage.organizeInvoiceFile(source, {
    tipo: 'recibida',
    fecha: '2026-02-10',
    ano: 2026,
    trimestre: 1,
    emisor_nombre: 'Proveedor Organiza SL',
    receptor_nombre: 'Titular SL',
    numero_factura: 'ORG-001',
    archivo_nombre_original: 'incoming-org.pdf',
    archivo_ruta: source,
  });

  const expected = path.join(
    storageRoot,
    '2026',
    '1T',
    '02_Recibidas_Gastos',
    'Proveedor_Organiza_SL',
    '2026-02-10_ORG-001.pdf'
  );

  assert.ok(existsSync(expected), 'file landed inside the temp STORAGE_PATH');
  assert.equal(path.resolve(returned), expected);
  assert.equal(existsSync(source), false, 'source upload was moved, not copied');

  // The real working-directory storage tree must never be touched.
  const realStorageCopy = path.join(
    process.cwd(),
    'storage',
    '2026',
    '1T',
    '02_Recibidas_Gastos',
    'Proveedor_Organiza_SL',
    '2026-02-10_ORG-001.pdf'
  );
  assert.equal(existsSync(realStorageCopy), false);
});

test('buildQuarterZipPackage produces a valid ZIP from :memory: invoices', async () => {
  const attached = path.join(storageRoot, 'justificante-venta.pdf');
  writeFileSync(attached, '%PDF-1.7 venta');

  dbApi.createInvoice(
    makeInvoice({
      tipo: 'emitida',
      numero_factura: 'V-ZIP-1',
      emisor_nombre: 'Titular SL',
      emisor_cif: 'A87654321',
      receptor_nombre: 'Cliente Zip SL',
      receptor_cif: 'B55555555',
      total: 121,
      archivo_ruta: attached,
      archivo_nombre_original: 'justificante-venta.pdf',
    })
  );
  dbApi.createInvoice(
    makeInvoice({ numero_factura: 'F-ZIP-1', base_imponible: 50, cuota_iva: 10.5, total: 60.5 })
  );

  const result = await exportPackage.buildQuarterZipPackage(2026, 1, undefined, {
    summaryVariant: 'route',
  });

  assert.ok(Buffer.isBuffer(result.buffer));
  assert.ok(result.buffer.length > 0, 'ZIP buffer is not empty');
  assert.equal(result.buffer.subarray(0, 2).toString('latin1'), 'PK', 'buffer has a ZIP signature');

  assert.equal(result.filename, 'Paquete_Fiscal_Asesoria_2026_T1.zip');
  assert.equal(result.excelFileName, 'Libro_Registro_Facturas_2026_T1.xlsx');
  assert.equal(result.emitidas.length, 1);
  assert.equal(result.recibidas.length, 1);
  assert.equal(result.stats.num_emitidas, 1);
  assert.equal(result.stats.num_recibidas, 1);
  assert.equal(result.stats.total_ingresos_total, 121);
  assert.equal(result.stats.total_gastos_total, 60.5);

  // Entry names live verbatim in the ZIP local headers.
  const entryNames = result.buffer.toString('latin1');
  assert.ok(entryNames.includes('Libro_Registro_Facturas_2026_T1.xlsx'));
  assert.ok(entryNames.includes('ContaSOL/IVR.xlsx'));
  assert.ok(entryNames.includes('ContaSOL/IVS.xlsx'));
  assert.ok(entryNames.includes('ContaSOL/INSTRUCCIONES_IMPORTACION_CONTASOL.txt'));
  assert.ok(entryNames.includes('Resumen_Fiscal_Asesoria.txt'));
  assert.ok(entryNames.includes('01_Facturas_Emitidas_Ingresos/'));
  assert.ok(entryNames.includes('2026-02-10_B55555555_V-ZIP-1_Cliente Zip SL.pdf'));
});

test('the email summary variant keeps the lightweight Resumen_Fiscal.txt', async () => {
  dbApi.createInvoice(makeInvoice({ numero_factura: 'F-MAIL-1' }));

  const result = await exportPackage.buildQuarterZipPackage(2026, 1, undefined, {
    summaryVariant: 'email',
  });

  assert.ok(Buffer.isBuffer(result.buffer));
  assert.ok(result.buffer.length > 0);
  assert.ok(result.buffer.toString('latin1').includes('Resumen_Fiscal.txt'));
});
