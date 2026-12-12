import type { BusinessSettings, DeducibilidadStatus, InvoiceItem, InvoiceType } from './types';
import type { ExtractedInvoiceData } from './ai';
import type { ExtractedInvoiceZod } from './ai-schema';
import {
  MULTI_RATE_IVA_TOLERANCE,
  deriveConceptoFromItems,
} from './fiscal-domain';

/**
 * Pure fiscal / concepto post-processing shared by every OCR entrypoint.
 *
 * Takes the raw (zod-validated) Gemini payload and normalises it into the
 * `ExtractedInvoiceData` contract consumed by the database layer. It performs
 * zero IO so it can be unit-tested without a database or an AI client.
 *
 * `settings` is part of the signature so settings-driven fiscal rules can be
 * added later without touching call sites; the current normalisation is
 * independent of it.
 */
export function postProcessExtractedInvoice(
  raw: ExtractedInvoiceZod,
  settings: BusinessSettings
): ExtractedInvoiceData {
  // Reserved for settings-driven fiscal rules; normalisation below is IO-free.
  void settings;

  // Consistency checks and normalizations
  const tipo: InvoiceType = raw.tipo === 'emitida' ? 'emitida' : 'recibida';
  const base_imponible = Number(raw.base_imponible) || 0;
  const cuota_iva = Number(raw.cuota_iva) || 0;
  const tipo_irpf = Number(raw.tipo_irpf) || 0;
  const cuota_irpf = Number(raw.cuota_irpf) || 0;
  const total = Number(raw.total) || Number((base_imponible + cuota_iva - cuota_irpf).toFixed(2));

  // Multi-rate VAT handling
  const desglose_iva = Array.isArray(raw.desglose_iva)
    ? raw.desglose_iva.map((d: any) => ({
        base: Number(d.base) || 0,
        tipo_iva: Number(d.tipo_iva) || 0,
        cuota_iva: Number(d.cuota_iva) || 0,
      }))
    : [];

  let tipo_iva = Number(raw.tipo_iva);

  // If there are multiple tax rates in desglose_iva or in items
  const itemVatRates = new Set(
    raw.items
      ?.map((it: any) => Number(it.tipo_iva))
      .filter((t: number) => !isNaN(t) && t > 0) || []
  );

  if (desglose_iva.length > 1 || itemVatRates.size > 1) {
    tipo_iva = -1; // Múltiple / Mixto
  } else if (desglose_iva.length === 1 && (isNaN(tipo_iva) || tipo_iva === -1)) {
    tipo_iva = desglose_iva[0].tipo_iva;
  } else if (isNaN(tipo_iva)) {
    tipo_iva = 21;
  }

  // Check if cuota_iva significantly differs from single rate (e.g. 86.50 != 700 * 0.21)
  if (tipo_iva > 0 && base_imponible > 0) {
    const expectedCuota = Number((base_imponible * (tipo_iva / 100)).toFixed(2));
    if (Math.abs(expectedCuota - cuota_iva) > MULTI_RATE_IVA_TOLERANCE) {
      tipo_iva = -1;
    }
  }

  // Default due date calculation
  let fecha_vencimiento = raw.fecha_vencimiento;
  if (!fecha_vencimiento && raw.fecha) {
    try {
      const d = new Date(raw.fecha);
      d.setDate(d.getDate() + 30);
      fecha_vencimiento = d.toISOString().split('T')[0];
    } catch {
      fecha_vencimiento = raw.fecha;
    }
  }

  // Deductibility verification
  let deducibilidad: DeducibilidadStatus = 'total';
  let motivo_deducibilidad = raw.motivo_deducibilidad || 'Factura completa válida.';

  if (tipo === 'recibida') {
    if (raw.es_ticket_simplificado || !raw.receptor_cif || raw.deducibilidad === 'ticket_simplificado') {
      deducibilidad = 'ticket_simplificado';
      motivo_deducibilidad = 'Ticket simplificado sin CIF del cliente. IVA no deducible en Modelo 303 (solo deducible en IRPF).';
    } else if (raw.deducibilidad === 'parcial') {
      deducibilidad = 'parcial';
      motivo_deducibilidad = raw.motivo_deducibilidad || 'Deducibilidad parcial.';
    } else {
      deducibilidad = 'total';
      motivo_deducibilidad = 'Factura completa con CIF receptor y emisor. 100% deducible.';
    }
  }

  // Sanitize items with individual line VAT rates
  const items: InvoiceItem[] = Array.isArray(raw.items)
    ? raw.items.map((it: any) => ({
        descripcion: String(it.descripcion || 'Producto / Servicio').trim(),
        cantidad: Number(it.cantidad) || 1,
        precio_unitario: Number(it.precio_unitario) || Number(it.total_linea) || 0,
        total_linea: Number(it.total_linea) || Number(it.precio_unitario) || 0,
        tipo_iva: it.tipo_iva !== undefined && !isNaN(Number(it.tipo_iva)) ? Number(it.tipo_iva) : (tipo_iva > 0 ? tipo_iva : 21),
      }))
    : [];

  const concepto = deriveConceptoFromItems(String(raw.concepto || ''), items, {
    preferMultipleItems: true,
    fallback: 'Compra / Servicio',
  });

  return {
    tipo,
    numero_factura: String(raw.numero_factura || 'S/N'),
    fecha: String(raw.fecha || new Date().toISOString().split('T')[0]),
    fecha_vencimiento: fecha_vencimiento || undefined,
    emisor_nombre: String(raw.emisor_nombre || 'Proveedor Desconocido'),
    emisor_cif: String(raw.emisor_cif || '').toUpperCase(),
    receptor_nombre: raw.receptor_nombre ? String(raw.receptor_nombre) : undefined,
    receptor_cif: raw.receptor_cif ? String(raw.receptor_cif).toUpperCase() : undefined,
    concepto,
    categoria: String(raw.categoria || 'Otros Gastos Deducibles'),
    base_imponible,
    tipo_iva,
    cuota_iva,
    tipo_irpf,
    cuota_irpf,
    total,
    metodo_pago: String(raw.metodo_pago || 'Transferencia'),
    deducibilidad,
    motivo_deducibilidad,
    desglose_iva,
    items,
  };
}
