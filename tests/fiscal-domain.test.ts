import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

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

const {
  FISCAL_ROUNDING_TOLERANCE,
  normalizeFiscalId,
  deriveConceptoFromItems,
  validateInvoiceAmounts,
} = await import('../src/lib/fiscal-domain');
const { auditInvoiceLegality } = await import('../src/lib/fiscalAudit');

test('normalizeFiscalId strips separators and uppercases', () => {
  assert.equal(normalizeFiscalId(' b-12.345_678 '), 'B12345678');
  assert.equal(normalizeFiscalId(null), '');
});

test('deriveConceptoFromItems strips SCRAP AEVAE and replaces generic concepto', () => {
  const res = deriveConceptoFromItems(
    'Compra de productos agrícolas, SCRAP AEVAE',
    [
      { descripcion: 'SCRAP AEVAE' },
      { descripcion: 'SOILCOP 20L' },
      { descripcion: 'ABONO NPK' },
      { descripcion: 'soilcop 20l' },
    ],
    { preferMultipleItems: true }
  );
  assert.equal(res, 'SOILCOP 20L, ABONO NPK');
});

test('validateInvoiceAmounts enforces bounds while allowing -1 multi-rate IVA sentinel', () => {
  assert.equal(
    validateInvoiceAmounts({ base_imponible: 100, tipo_iva: -1, cuota_iva: 15, total: 115 }),
    null
  );
  assert.ok(validateInvoiceAmounts({ total: 20_000_000 }));
  assert.ok(validateInvoiceAmounts({ tipo_irpf: -5 }));
  assert.ok(validateInvoiceAmounts({ tipo_iva: 120 }));
  assert.ok(
    validateInvoiceAmounts({ items: [{ cantidad: 2_000_000, precio_unitario: 1 }] }, { validateItems: true })
  );
});

test('auditInvoiceLegality respects the shared 0.05 rounding tolerance', () => {
  assert.equal(FISCAL_ROUNDING_TOLERANCE, 0.05);
  const ok = auditInvoiceLegality({
    tipo: 'recibida',
    base_imponible: 100,
    cuota_iva: 21,
    cuota_irpf: 0,
    total: 121.04,
    emisor_cif: 'B12345678',
    numero_factura: 'F-1',
    fecha: '2026-12-01',
    fecha_vencimiento: '',
    emisor_nombre: 'Proveedor',
    concepto: 'Servicio',
    categoria: 'General',
    tipo_iva: 21,
    tipo_irpf: 0,
    trimestre: 4,
    ano: 2026,
    archivo_ruta: '',
    ocr_raw: '',
  } as any);
  assert.equal(ok.matematicasCuadran, true);
});
