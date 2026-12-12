export type InvoiceType = 'emitida' | 'recibida';
export type PaymentStatus = 'pagada' | 'pendiente';
export type DeducibilidadStatus = 'total' | 'parcial' | 'ticket_simplificado';

export interface DesgloseIvaItem {
  base: number;
  tipo_iva: number;
  cuota_iva: number;
}

export interface InvoiceItem {
  id?: number;
  invoice_id?: number;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  total_linea: number;
  tipo_iva?: number;
}

export interface Invoice {
  id: number;
  tipo: InvoiceType;
  numero_factura: string;
  fecha: string; // YYYY-MM-DD
  fecha_vencimiento?: string; // YYYY-MM-DD (para calendarios de cobros/pagos)
  trimestre: number; // 1, 2, 3, 4
  ano: number; // e.g. 2026
  emisor_nombre: string;
  emisor_cif: string;
  receptor_nombre?: string;
  receptor_cif?: string;
  concepto: string;
  categoria: string;
  base_imponible: number;
  tipo_iva: number; // e.g. 21, 10, 4, 0 o -1 para múltiple/mixto
  cuota_iva: number;
  tipo_irpf: number; // e.g. 15, 7, 0
  cuota_irpf: number;
  total: number;
  metodo_pago: string;
  estado_pago: PaymentStatus;
  informada_asesoria: number; // 0 = Pendiente de enviar, 1 = Informada/Enviada
  fecha_informada?: string; // Fecha en que se informó
  impresa?: number; // 0 = Sin imprimir, 1 = Impresa
  fecha_impresa?: string | null; // Fecha en que se imprimió
  deducibilidad: DeducibilidadStatus; // Semáforo fiscal
  motivo_deducibilidad?: string;
  archivo_nombre_original?: string;
  archivo_ruta?: string;
  archivo_mime?: string;
  ocr_raw?: string;
  items?: InvoiceItem[]; // Lista de productos identificados
  desglose_iva?: DesgloseIvaItem[]; // Desglose de tipos de IVA múltiples
  // Campos de cumplimiento reglamentario VeriFactu (RD 1007/2023 - Ley Antifraude)
  verifactu_estado?: VeriFactuStatus; // 'borrador', 'expedida', 'rectificada'
  verifactu_hash?: string; // Huella criptográfica SHA-256 encadenada
  verifactu_prev_hash?: string; // Huella de la factura anterior
  verifactu_timestamp?: string; // Fecha y hora ISO exacta de generación del registro
  verifactu_qr_url?: string; // URL canónica para cotejo mediante código QR de la AEAT
  es_rectificativa?: number; // 1 si es factura rectificativa
  rectifica_factura_id?: number; // ID de la factura original que rectifica
  creado_en?: string;
}

export interface BusinessSettings {
  nombre_titular: string;
  cif_titular: string;
  email_titular: string;
  email_asesoria: string;
  nombre_asesor: string;
  gemini_api_key?: string;
  regimen_iva: string; // e.g. 'General', 'Recargo de Equivalencia'
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_secure?: boolean;
  telegram_bot_token?: string;
  telegram_chat_id?: string;
  telegram_enabled?: boolean;
  imap_host?: string;
  imap_port?: number;
  imap_user?: string;
  imap_pass?: string;
  imap_secure?: boolean;
  imap_folder?: string;
  imap_enabled?: boolean;
  verifactu_modo_estricto?: boolean; // Inmutabilidad legal estricta RD 1007/2023 (false por defecto mientras no sea obligatorio)
}

export interface SubscriptionPriceAlert {
  emisor_nombre: string;
  emisor_cif: string;
  categoria: string;
  ultimo_total: number;
  ultima_fecha: string;
  ultimo_numero: string;
  anterior_total: number;
  anterior_fecha: string;
  anterior_numero: string;
  diferencia_eur: number;
  diferencia_pct: number;
  es_subida: boolean;
  es_bajada: boolean;
  num_facturas_historicas: number;
}

export interface YearOverYearComparison {
  ano_actual: number;
  ano_anterior: number;
  ingresos_actual: number;
  ingresos_anterior: number;
  ingresos_diff_pct: number;
  gastos_actual: number;
  gastos_anterior: number;
  gastos_diff_pct: number;
  neto_actual: number;
  neto_anterior: number;
  neto_diff_pct: number;
  trimestres: Array<{
    trimestre: number;
    ingresos_actual: number;
    ingresos_anterior: number;
    gastos_actual: number;
    gastos_anterior: number;
    neto_actual: number;
    neto_anterior: number;
  }>;
  categorias: Array<{
    categoria: string;
    total_actual: number;
    total_anterior: number;
    diff_pct: number;
  }>;
}

export interface FiscalHucha {
  total_facturado_neto: number;
  reserva_iva: number;
  reserva_irpf: number;
  total_reserva_hacienda: number;
  dinero_disponible_real: number;
}

export interface CalendarInvoiceEvent {
  id: number;
  tipo: InvoiceType;
  numero_factura: string;
  contraparte: string;
  cif: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  total: number;
  estado_pago: PaymentStatus;
  dias_restantes: number;
  vencida: boolean;
}

export interface QuarterStats {
  trimestre: number;
  ano: number;
  total_ingresos_base: number;
  total_ingresos_iva: number;
  total_ingresos_irpf: number;
  total_ingresos_total: number;
  num_emitidas: number;
  
  total_gastos_base: number;
  total_gastos_iva: number;
  total_gastos_irpf: number;
  total_gastos_total: number;
  num_recibidas: number;
  
  num_informadas: number;
  num_pendientes: number;
  num_impresas?: number;
  num_pendientes_imprimir?: number;
  
  balance_iva: number; // IVA Repercutido - IVA Soportado (Positivo = A pagar a Hacienda en Modelo 303)
  resultado_neto: number; // Base Ingresos - Base Gastos
}

export function getQuarterFromDate(dateStr: string): { ano: number; trimestre: number } {
  const d = new Date(dateStr);
  const month = d.getMonth() + 1; // 1 - 12
  const ano = d.getFullYear() || new Date().getFullYear();
  let trimestre = 1;
  if (month >= 1 && month <= 3) trimestre = 1;
  else if (month >= 4 && month <= 6) trimestre = 2;
  else if (month >= 7 && month <= 9) trimestre = 3;
  else trimestre = 4;
  return { ano, trimestre };
}

export const CATEGORIAS_GASTOS = [
  'Suministros (Luz, Agua, Gas)',
  'Telefonía e Internet',
  'Software y SaaS / Suscripciones',
  'Servicios Profesionales (Asesoría, Legal)',
  'Material y Equipos de Oficina',
  'Alquiler de Oficina / Coworking',
  'Publicidad y Marketing Digital',
  'Desplazamientos, Combustible y Dietas',
  'Seguros e Impuestos Locales',
  'Cuota de Autónomos / Seg. Social',
  'Mercaderías / Materias Primas',
  'Otros Gastos Deducibles',
];

export const CATEGORIAS_INGRESOS = [
  'Servicios Profesionales / Consultoría',
  'Desarrollo de Software / IT',
  'Diseño y Creatividad',
  'Venta de Productos / Comercio',
  'Formación / Cursos',
  'Otros Ingresos',
];

export interface PortalToken {
  id: number;
  token: string;
  nombre_gestor?: string;
  ano: number;
  trimestre: number;
  pin_code?: string;
  fecha_expiracion?: string;
  activo: number; // 1 = activo, 0 = revocado
  visitas: number;
  creado_en: string;
}

export interface AppUser {
  id: number;
  username: string;
  is_default: boolean;
  token_version: number;
  creado_en: string;
}

export type VeriFactuStatus = 'borrador' | 'expedida' | 'rectificada';

export type BackgroundJobType = 'ocr_single' | 'ocr_batch' | 'imap_sync' | 'verifactu_seal';
export type BackgroundJobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';

export interface BackgroundJob {
  id: string;
  tipo: BackgroundJobType;
  estado: BackgroundJobStatus;
  prioridad: number;
  payload_json: string;
  resultado_json?: string;
  progreso_actual: number;
  progreso_total: number;
  paso_actual?: string;
  error_mensaje?: string;
  intentos: number;
  max_intentos: number;
  creado_en?: string;
  iniciado_en?: string;
  finalizado_en?: string;
}


