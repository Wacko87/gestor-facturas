import { z } from 'zod';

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
