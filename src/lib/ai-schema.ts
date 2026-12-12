import { z } from 'zod';
import { Type } from '@google/genai';

export const InvoiceItemSchema = z.object({
  descripcion: z.string().default('Producto / Servicio'),
  cantidad: z.coerce.number().default(1),
  precio_unitario: z.coerce.number().default(0),
  total_linea: z.coerce.number().default(0),
  tipo_iva: z.coerce.number().optional().default(21),
});

export const DesgloseIvaSchema = z.object({
  base: z.coerce.number().default(0),
  tipo_iva: z.coerce.number().default(21),
  cuota_iva: z.coerce.number().default(0),
});

export const ExtractedInvoiceSchema = z.object({
  tipo: z.enum(['emitida', 'recibida']).catch('recibida'),
  numero_factura: z.string().catch('SIN_NUMERO'),
  es_ticket_simplificado: z.boolean().optional().default(false),
  fecha: z
    .string()
    .catch(() => new Date().toISOString().slice(0, 10)),
  fecha_vencimiento: z.string().optional().nullable().catch(null),
  emisor_nombre: z.string().catch('Proveedor'),
  emisor_cif: z.string().catch('SIN_CIF'),
  receptor_nombre: z.string().optional().nullable().catch(''),
  receptor_cif: z.string().optional().nullable().catch(''),
  concepto: z.string().catch('Compra / Venta'),
  categoria: z.string().catch('General'),
  base_imponible: z.coerce.number().catch(0),
  tipo_iva: z.coerce.number().catch(21),
  cuota_iva: z.coerce.number().catch(0),
  tipo_irpf: z.coerce.number().catch(0),
  cuota_irpf: z.coerce.number().catch(0),
  total: z.coerce.number().catch(0),
  metodo_pago: z.string().catch('Transferencia'),
  deducibilidad: z.enum(['total', 'parcial', 'ticket_simplificado', 'ninguna']).catch('total'),
  motivo_deducibilidad: z.string().catch(''),
  desglose_iva: z.array(DesgloseIvaSchema).optional().catch([]),
  items: z.array(InvoiceItemSchema).catch([]),
  confianza: z.string().optional().catch('alta'),
});

export type ExtractedInvoiceZod = z.infer<typeof ExtractedInvoiceSchema>;

/**
 * Gemini structured-output contract.
 *
 * Single owner of the field names/descriptions requested from the model. Keep
 * it aligned with `ExtractedInvoiceSchema` above: that Zod schema validates the
 * model response, this JSON schema constrains its generation.
 */
export const GEMINI_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tipo: {
      type: Type.STRING,
      description: "Tipo de factura: 'emitida' o 'recibida'",
    },
    numero_factura: {
      type: Type.STRING,
      description: 'Número, serie o código de factura o ticket',
    },
    fecha: {
      type: Type.STRING,
      description: 'Fecha de expedición en formato YYYY-MM-DD',
    },
    fecha_vencimiento: {
      type: Type.STRING,
      description: 'Fecha límite de pago o cobro (YYYY-MM-DD)',
    },
    es_ticket_simplificado: {
      type: Type.BOOLEAN,
      description: 'True si es ticket sin NIF del cliente, False si es factura completa con NIF',
    },
    emisor_nombre: {
      type: Type.STRING,
      description: 'Nombre o razón social del emisor / proveedor',
    },
    emisor_cif: {
      type: Type.STRING,
      description: 'CIF o NIF del emisor',
    },
    receptor_nombre: {
      type: Type.STRING,
      description: 'Nombre o razón social del cliente / receptor',
    },
    receptor_cif: {
      type: Type.STRING,
      description: 'CIF o NIF del receptor',
    },
    concepto: {
      type: Type.STRING,
      description: 'Nombre específico de los productos o servicios facturados. Si hay varios productos, enumera obligatoriamente sus nombres o marcas separados por comas (ejemplo: "SOILCOP 20L, ABONO NPK"). NUNCA uses frases genéricas y OMITE siempre tasas o cargos de reciclaje como "SCRAP AEVAE".',
    },
    categoria: {
      type: Type.STRING,
      description: 'Categoría contable sugerida',
    },
    base_imponible: {
      type: Type.NUMBER,
      description: 'Base imponible total en euros',
    },
    tipo_iva: {
      type: Type.NUMBER,
      description: 'Porcentaje de IVA general (21, 10, 4, 0). Si hay múltiples tipos de IVA distintos en la factura, indica -1.',
    },
    cuota_iva: {
      type: Type.NUMBER,
      description: 'Cuota TOTAL de IVA en euros sumando todos los tipos desglosados en el documento.',
    },
    tipo_irpf: {
      type: Type.NUMBER,
      description: 'Porcentaje de retención IRPF (15, 7, 0)',
    },
    cuota_irpf: {
      type: Type.NUMBER,
      description: 'Cuota de retención IRPF en euros',
    },
    total: {
      type: Type.NUMBER,
      description: 'Total final a pagar o cobrar en euros',
    },
    metodo_pago: {
      type: Type.STRING,
      description: 'Forma de pago (Transferencia, Tarjeta, Domiciliación, Efectivo, etc.)',
    },
    deducibilidad: {
      type: Type.STRING,
      description: "'total', 'ticket_simplificado', o 'parcial'",
    },
    motivo_deducibilidad: {
      type: Type.STRING,
      description: 'Explicación del criterio de deducibilidad para la asesoría',
    },
    desglose_iva: {
      type: Type.ARRAY,
      description: 'Desglose de bases y cuotas por cada tipo impositivo si existen en el documento',
      items: {
        type: Type.OBJECT,
        properties: {
          base: { type: Type.NUMBER },
          tipo_iva: { type: Type.NUMBER },
          cuota_iva: { type: Type.NUMBER },
        },
        required: ['base', 'tipo_iva', 'cuota_iva'],
      },
    },
    items: {
      type: Type.ARRAY,
      description: 'Desglose individual de productos o servicios',
      items: {
        type: Type.OBJECT,
        properties: {
          descripcion: { type: Type.STRING },
          cantidad: { type: Type.NUMBER },
          precio_unitario: { type: Type.NUMBER },
          total_linea: { type: Type.NUMBER },
          tipo_iva: { type: Type.NUMBER, description: 'Porcentaje de IVA aplicable a esta línea' },
        },
        required: ['descripcion', 'total_linea'],
      },
    },
  },
  required: [
    'tipo',
    'numero_factura',
    'fecha',
    'emisor_nombre',
    'emisor_cif',
    'concepto',
    'base_imponible',
    'total',
  ],
};
