import { registerHooks } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import type { BusinessSettings } from '../src/lib/types';
import type { ExtractedInvoiceZod } from '../src/lib/ai-schema';
import type { IngestionDeps, OcrAdapter, StageFileFn } from '../src/lib/ingestion';

// Same lightweight resolver used by tests/db.test.ts: Node's native TypeScript
// stripping needs explicit extensions, while src/ uses extensionless imports.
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
const ingestion = await import('../src/lib/ingestion');
const { postProcessExtractedInvoice } = await import('../src/lib/ai-postprocess');

// Isolated staging directory every injected writer writes into. Cleaned up once.
const stagingDir = mkdtempSync(path.join(os.tmpdir(), 'gestor-facturas-ingestion-'));
let stagedCounter = 0;

after(() => {
  rmSync(stagingDir, { recursive: true, force: true });
});

function makePdfBuffer(marker = 'factura'): Buffer {
  return Buffer.from(`%PDF-1.7\n% ${marker}\n%%EOF\n`, 'latin1');
}

function makeRaw(overrides: Partial<ExtractedInvoiceZod> = {}): ExtractedInvoiceZod {
  return {
    tipo: 'recibida',
    numero_factura: 'F-ING-1',
    es_ticket_simplificado: false,
    fecha: '2026-02-10',
    fecha_vencimiento: '2026-03-12',
    emisor_nombre: 'Proveedor Ingesta SL',
    emisor_cif: 'B12345678',
    receptor_nombre: 'Gestor Facturas SL',
    receptor_cif: 'A87654321',
    concepto: 'Material de oficina',
    categoria: 'Material y Equipos de Oficina',
    base_imponible: 100,
    tipo_iva: 21,
    cuota_iva: 21,
    tipo_irpf: 0,
    cuota_irpf: 0,
    total: 121,
    metodo_pago: 'Transferencia',
    deducibilidad: 'total',
    motivo_deducibilidad: 'Factura completa',
    desglose_iva: [],
    items: [],
    confianza: 'alta',
    ...overrides,
  };
}

function makeAdapter(raw: ExtractedInvoiceZod = makeRaw()): { adapter: OcrAdapter; calls: () => number } {
  let calls = 0;
  return {
    adapter: async () => {
      calls++;
      return raw;
    },
    calls: () => calls,
  };
}

const testStageFile: StageFileFn = (buffer, ctx) => {
  const fileName = `${Date.now()}_${stagedCounter++}${ctx.ext}`;
  const absolutePath = path.join(stagingDir, fileName);
  writeFileSync(absolutePath, buffer);
  return { fileName, absolutePath, storedPath: absolutePath };
};

function deps(adapter: OcrAdapter): IngestionDeps {
  return {
    ocrAdapter: adapter,
    stageFile: testStageFile,
    now: () => new Date('2026-02-10T10:00:00.000Z'),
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

test('invalid magic bytes are rejected before calling the OCR adapter', async () => {
  const { adapter, calls } = makeAdapter();

  await assert.rejects(
    () =>
      ingestion.extractInvoiceWithPipeline(
        { buffer: Buffer.from('#!/bin/sh\necho not-an-invoice'), mimeType: 'application/pdf' },
        { ocrAdapter: adapter, stageFile: testStageFile }
      ),
    (err: unknown) => err instanceof ingestion.InvalidInvoiceFileError
  );

  assert.equal(calls(), 0, 'OCR adapter must never run for invalid content');
});

test('identical bytes hit ocr_cache and call the OCR adapter only once', async () => {
  const { adapter, calls } = makeAdapter();
  const buffer = makePdfBuffer('cache');

  const first = await ingestion.extractInvoiceWithPipeline(
    { buffer, mimeType: 'application/pdf' },
    { ocrAdapter: adapter }
  );
  const second = await ingestion.extractInvoiceWithPipeline(
    { buffer, mimeType: 'application/pdf' },
    { ocrAdapter: adapter }
  );

  assert.equal(first.fromCache, false);
  assert.equal(second.fromCache, true);
  assert.equal(calls(), 1, 'second call must be served from ocr_cache');
  assert.equal(first.fileHash, second.fileHash);
  assert.deepEqual(second.data, first.data);
});

test('ingestInvoice persists the invoice and writes the staged file', async () => {
  const { adapter } = makeAdapter();
  const buffer = makePdfBuffer('ingest');

  const result = await ingestion.ingestInvoice(
    { buffer, mimeType: 'application/pdf', originalName: 'factura-proveedor.pdf' },
    deps(adapter)
  );

  assert.equal(result.status, 'created');
  assert.equal(result.fromCache, false);
  assert.ok(result.invoice.id > 0);
  assert.ok(result.stagedFile, 'staged file metadata is returned');
  assert.ok(existsSync(result.stagedFile!.absolutePath), 'staged file exists on disk');
  assert.deepEqual(readFileSync(result.stagedFile!.absolutePath), buffer);

  assert.equal(result.invoice.numero_factura, 'F-ING-1');
  assert.equal(result.invoice.emisor_cif, 'B12345678');
  assert.equal(result.invoice.total, 121);
  assert.equal(result.invoice.archivo_nombre_original, 'factura-proveedor.pdf');
  // The temp staging dir lives outside uploads/, so no relocation happens.
  assert.equal(result.invoice.archivo_ruta, result.stagedFile!.absolutePath);

  const persisted = dbApi.getInvoiceById(result.invoice.id);
  assert.equal(persisted?.numero_factura, 'F-ING-1');
  assert.equal(dbApi.getAllInvoices({}).length, 1);
});

test('duplicate detection skips creating a second invoice', async () => {
  const { adapter, calls } = makeAdapter();
  const buffer = makePdfBuffer('duplicate');
  const sharedDeps = deps(adapter);

  const first = await ingestion.ingestInvoice(
    { buffer, mimeType: 'application/pdf', originalName: 'uno.pdf' },
    sharedDeps
  );
  const second = await ingestion.ingestInvoice(
    { buffer, mimeType: 'application/pdf', originalName: 'dos.pdf' },
    sharedDeps
  );

  assert.equal(first.status, 'created');
  assert.equal(second.status, 'duplicate');
  assert.equal(second.invoice.id, first.invoice.id);
  assert.ok(second.duplicateReason);
  assert.equal(second.stagedFile, undefined, 'duplicates are never staged');
  assert.equal(calls(), 1, 'cached bytes mean no second OCR call');
  assert.equal(dbApi.getAllInvoices({}).length, 1);
});

test('postProcessExtractedInvoice is pure and applies the fiscal/concepto rules', () => {
  const result = postProcessExtractedInvoice(
    makeRaw({
      concepto: 'Compra de productos',
      receptor_cif: '',
      base_imponible: 700,
      cuota_iva: 86.5,
      total: 786.5,
      tipo_iva: 21,
      desglose_iva: [
        { base: 550, tipo_iva: 10, cuota_iva: 55 },
        { base: 150, tipo_iva: 21, cuota_iva: 31.5 },
      ],
      items: [
        { descripcion: 'SOILCOP 20L', cantidad: 1, precio_unitario: 550, total_linea: 550, tipo_iva: 10 },
        { descripcion: 'ABONO NPK', cantidad: 1, precio_unitario: 150, total_linea: 150, tipo_iva: 21 },
        { descripcion: 'SCRAP AEVAE', cantidad: 1, precio_unitario: 0, total_linea: 0, tipo_iva: 21 },
      ],
    }),
    {} as BusinessSettings
  );

  assert.equal(result.tipo, 'recibida');
  assert.equal(result.tipo_iva, -1, 'multiple VAT rates collapse to mixed');
  assert.equal(result.deducibilidad, 'ticket_simplificado', 'no receptor CIF means simplified ticket');
  assert.equal(result.concepto, 'SOILCOP 20L, ABONO NPK', 'generic concepto is rebuilt from items, SCRAP omitted');
  assert.equal(result.items.length, 3);
});
