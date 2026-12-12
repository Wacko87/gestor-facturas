import * as XLSX from 'xlsx';
import type { Invoice, QuarterStats } from './types';

/** Neutralizes Excel/CSV formula injection prefixes (=, +, -, @, tab, CR). */
export function sanitizeExcelCell(value: string | null | undefined): string {
  const str = value ?? '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

// Helper to format date YYYY-MM-DD -> DD/MM/AAAA for ContaSOL
export function formatDateContaSol(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

// Helper to determine standard Spanish PGC account for expenses
export function getExpenseAccount(categoria?: string): string {
  const cat = (categoria || '').toLowerCase();
  if (cat.includes('suministr') || cat.includes('luz') || cat.includes('agua') || cat.includes('telef') || cat.includes('internet') || cat.includes('fibra')) {
    return '628000000'; // Suministros
  }
  if (cat.includes('asesor') || cat.includes('legal') || cat.includes('profesional') || cat.includes('abogad') || cat.includes('gestor')) {
    return '623000000'; // Servicios de profesionales independientes
  }
  if (cat.includes('alquiler') || cat.includes('arrendam')) {
    return '621000000'; // Arrendamientos y cánones
  }
  if (cat.includes('reparaci') || cat.includes('mantenim')) {
    return '622000000'; // Reparaciones y conservación
  }
  if (cat.includes('segur')) {
    return '625000000'; // Primas de seguros
  }
  if (cat.includes('publicidad') || cat.includes('marketing') || cat.includes('anuncio') || cat.includes('campaña')) {
    return '627000000'; // Publicidad, propaganda y relaciones públicas
  }
  if (cat.includes('compra') || cat.includes('mercader') || cat.includes('material')) {
    return '600000000'; // Compras de mercaderías
  }
  if (cat.includes('viaje') || cat.includes('transporte') || cat.includes('peaje') || cat.includes('parking') || cat.includes('gasolina')) {
    return '624000000'; // Transportes
  }
  if (cat.includes('tributo') || cat.includes('tasa') || cat.includes('impuesto')) {
    return '631000000'; // Otros tributos
  }
  return '629000000'; // Otros servicios (SaaS, hosting, suministros de oficina, general)
}

// Map emitidas for ContaSOL IVR (IVA Repercutido / Ventas)
export function mapContaSolIVR(emitidas: Invoice[]) {
  return emitidas.map((inv, idx) => ({
    'REGISTRO': idx + 1,
    'LIBRO': 1,
    'FECHA': formatDateContaSol(inv.fecha),
    'CUENTA': '430000000',
    'FACTURA': sanitizeExcelCell(inv.numero_factura),
    'NOMBRE': sanitizeExcelCell(inv.receptor_nombre || 'Cliente'),
    'NIF': sanitizeExcelCell(inv.receptor_cif || ''),
    'BASE': Number(inv.base_imponible.toFixed(2)),
    'PORC_IVA': inv.tipo_iva < 0 ? Number(((inv.cuota_iva / (inv.base_imponible || 1)) * 100).toFixed(2)) : Number(inv.tipo_iva.toFixed(2)),
    'CUOTA_IVA': Number(inv.cuota_iva.toFixed(2)),
    'PORC_IRPF': Number((inv.tipo_irpf || 0).toFixed(2)),
    'CUOTA_IRPF': Number((inv.cuota_irpf || 0).toFixed(2)),
    'TOTAL': Number(inv.total.toFixed(2)),
    'CTA_VENTAS': '705000000',
    'CTA_IVA': '477000000',
    'CONCEPTO': sanitizeExcelCell(
      inv.es_rectificativa
        ? `[RECTIFICATIVA${inv.rectifica_factura_id ? ` Ref #${inv.rectifica_factura_id}` : ''}] ${inv.concepto || `Factura ${inv.numero_factura}`}`
        : (inv.concepto || `Factura ${inv.numero_factura}`)
    ),
  }));
}

// Map recibidas for ContaSOL IVS (IVA Soportado / Compras y Gastos)
export function mapContaSolIVS(recibidas: Invoice[]) {
  return recibidas.map((inv, idx) => {
    const isService = !inv.categoria?.toLowerCase().includes('compra') && !inv.categoria?.toLowerCase().includes('mercader');
    const ctaProveedor = isService ? '410000000' : '400000000';
    const ctaGasto = getExpenseAccount(inv.categoria);
    const deducible = inv.deducibilidad === 'ticket_simplificado' ? 'N' : 'S';

    return {
      'REGISTRO': idx + 1,
      'LIBRO': 1,
      'FECHA': formatDateContaSol(inv.fecha),
      'CUENTA': ctaProveedor,
      'FACTURA': sanitizeExcelCell(inv.numero_factura),
      'NOMBRE': sanitizeExcelCell(inv.emisor_nombre),
      'NIF': sanitizeExcelCell(inv.emisor_cif),
      'BASE': Number(inv.base_imponible.toFixed(2)),
      'PORC_IVA': inv.tipo_iva < 0 ? Number(((inv.cuota_iva / (inv.base_imponible || 1)) * 100).toFixed(2)) : Number(inv.tipo_iva.toFixed(2)),
      'CUOTA_IVA': Number(inv.cuota_iva.toFixed(2)),
      'PORC_IRPF': Number((inv.tipo_irpf || 0).toFixed(2)),
      'CUOTA_IRPF': Number((inv.cuota_irpf || 0).toFixed(2)),
      'TOTAL': Number(inv.total.toFixed(2)),
      'DEDUCIBLE': deducible,
      'CTA_GASTOS': ctaGasto,
      'CTA_IVA': '472000000',
      'CONCEPTO': sanitizeExcelCell(inv.concepto || `Factura ${inv.numero_factura} ${inv.emisor_nombre}`),
    };
  });
}

/**
 * Genera el Libro de Registro en Excel para la asesoría.
 * Mantiene intactas las 3 hojas originales enriquecidas para revisión visual
 * y añade las pestañas nativas ContaSOL_IVR y ContaSOL_IVS.
 */
export function generateGestoriaExcel(
  emitidas: Invoice[],
  recibidas: Invoice[],
  stats: QuarterStats,
  trimestre: number,
  ano: number
): Buffer {
  const wb = XLSX.utils.book_new();

  // Helper to map invoice row for visual reading
  const mapInvoice = (inv: Invoice, isEmitida: boolean) => ({
    'Fecha': inv.fecha,
    'Vencimiento': inv.fecha_vencimiento || inv.fecha,
    'Trimestre': `T${inv.trimestre}`,
    'Nº Factura': sanitizeExcelCell(inv.numero_factura),
    [isEmitida ? 'NIF Cliente' : 'CIF Proveedor']: sanitizeExcelCell(isEmitida ? (inv.receptor_cif || '-') : inv.emisor_cif),
    [isEmitida ? 'Nombre Cliente' : 'Nombre Proveedor']: sanitizeExcelCell(isEmitida ? (inv.receptor_nombre || '-') : inv.emisor_nombre),
    'Concepto': sanitizeExcelCell(inv.concepto || ''),
    'Categoría': sanitizeExcelCell(inv.categoria || 'General'),
    'Base Imponible (€)': Number(inv.base_imponible.toFixed(2)),
    '% IVA': inv.tipo_iva < 0 ? 'Múltiple' : `${inv.tipo_iva}%`,
    'Cuota IVA (€)': Number(inv.cuota_iva.toFixed(2)),
    '% IRPF': `${inv.tipo_irpf}%`,
    'Retención IRPF (€)': Number(inv.cuota_irpf.toFixed(2)),
    'Total Factura (€)': Number(inv.total.toFixed(2)),
    'Deducibilidad Fiscal': isEmitida 
      ? 'Venta (Total)' 
      : (inv.deducibilidad === 'ticket_simplificado' 
          ? 'Ticket Simplificado (IVA No deducible Mod. 303)' 
          : (inv.deducibilidad === 'parcial' ? 'Deducibilidad Parcial' : '100% Deducible')),
    'Método Pago': inv.metodo_pago || 'Transferencia',
    'Estado': inv.estado_pago === 'pagada' ? 'Pagada' : 'Pendiente',
    'Enviada Asesoría': inv.informada_asesoria ? 'Sí' : 'No',
    'Archivo Justificante': sanitizeExcelCell(inv.archivo_nombre_original || ''),
  });

  // Sheet 1: Emitidas (Ingresos)
  const emitidasData = emitidas.map((inv) => mapInvoice(inv, true));
  const wsEmitidas = XLSX.utils.json_to_sheet(emitidasData);
  wsEmitidas['!cols'] = [
    { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 14 },
    { wch: 30 }, { wch: 32 }, { wch: 24 }, { wch: 18 },
    { wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 18 },
    { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 35 },
  ];
  XLSX.utils.book_append_sheet(wb, wsEmitidas, '1. Facturas Emitidas (Ventas)');

  // Sheet 2: Recibidas (Gastos)
  const recibidasData = recibidas.map((inv) => mapInvoice(inv, false));
  const wsRecibidas = XLSX.utils.json_to_sheet(recibidasData);
  wsRecibidas['!cols'] = [
    { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 14 },
    { wch: 30 }, { wch: 32 }, { wch: 24 }, { wch: 18 },
    { wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 18 },
    { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 35 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRecibidas, '2. Facturas Recibidas (Gastos)');

  // Sheet 3: Resumen Trimestral para Asesoría
  const resumenData = [
    { 'Concepto Fiscal': 'Ejercicio / Año', 'Valor': ano },
    { 'Concepto Fiscal': 'Periodo', 'Valor': trimestre === 0 ? 'Resumen Anual Completo' : `Trimestre ${trimestre} (T${trimestre})` },
    { 'Concepto Fiscal': '', 'Valor': '' },
    { 'Concepto Fiscal': '--- VENTAS / INGRESOS ---', 'Valor': '' },
    { 'Concepto Fiscal': 'Nº Facturas Emitidas', 'Valor': stats.num_emitidas },
    { 'Concepto Fiscal': 'Base Imponible Total Ingresos (€)', 'Valor': stats.total_ingresos_base },
    { 'Concepto Fiscal': 'IVA Repercutido Cobrado (€)', 'Valor': stats.total_ingresos_iva },
    { 'Concepto Fiscal': 'Retenciones IRPF Soportadas (€)', 'Valor': stats.total_ingresos_irpf },
    { 'Concepto Fiscal': 'Total Facturado Ingresos (€)', 'Valor': stats.total_ingresos_total },
    { 'Concepto Fiscal': '', 'Valor': '' },
    { 'Concepto Fiscal': '--- COMPRAS / GASTOS ---', 'Valor': '' },
    { 'Concepto Fiscal': 'Nº Facturas Recibidas', 'Valor': stats.num_recibidas },
    { 'Concepto Fiscal': 'Base Imponible Total Gastos (€)', 'Valor': stats.total_gastos_base },
    { 'Concepto Fiscal': 'IVA Soportado Deducible (€)', 'Valor': stats.total_gastos_iva },
    { 'Concepto Fiscal': 'Retenciones IRPF Practicadas (€)', 'Valor': stats.total_gastos_irpf },
    { 'Concepto Fiscal': 'Total Pagado Gastos (€)', 'Valor': stats.total_gastos_total },
    { 'Concepto Fiscal': '', 'Valor': '' },
    { 'Concepto Fiscal': '--- LIQUIDACIÓN FISCAL ESTIMADA ---', 'Valor': '' },
    { 'Concepto Fiscal': 'Resultado Neto (Base Ingresos - Base Gastos) (€)', 'Valor': stats.resultado_neto },
    { 'Concepto Fiscal': 'Estimación Modelo 303 (IVA Repercutido - Soportado) (€)', 'Valor': stats.balance_iva },
    { 'Concepto Fiscal': 'Signo Liquidación IVA', 'Valor': stats.balance_iva > 0 ? 'A INGRESAR (A pagar a Hacienda)' : stats.balance_iva < 0 ? 'A COMPENSAR (A favor del autónomo)' : 'CERO (Sin saldo)' },
  ];
  const wsResumen = XLSX.utils.json_to_sheet(resumenData);
  wsResumen['!cols'] = [{ wch: 50 }, { wch: 35 }];
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen Fiscal Asesor');

  // Sheet 4: ContaSOL_IVR (Ventas)
  const contasolIVRData = mapContaSolIVR(emitidas);
  const wsContaSolIVR = XLSX.utils.json_to_sheet(contasolIVRData);
  XLSX.utils.book_append_sheet(wb, wsContaSolIVR, 'ContaSOL_IVR');

  // Sheet 5: ContaSOL_IVS (Gastos)
  const contasolIVSData = mapContaSolIVS(recibidas);
  const wsContaSolIVS = XLSX.utils.json_to_sheet(contasolIVSData);
  XLSX.utils.book_append_sheet(wb, wsContaSolIVS, 'ContaSOL_IVS');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
}

/**
 * Genera el fichero individual IVR.xlsx estándar para ContaSOL (IVA Repercutido)
 */
export function generateContaSolIVR(emitidas: Invoice[]): Buffer {
  const wb = XLSX.utils.book_new();
  const data = mapContaSolIVR(emitidas);
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'IVR');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
}

/**
 * Genera el fichero individual IVS.xlsx estándar para ContaSOL (IVA Soportado)
 */
export function generateContaSolIVS(recibidas: Invoice[]): Buffer {
  const wb = XLSX.utils.book_new();
  const data = mapContaSolIVS(recibidas);
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'IVS');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
}

/**
 * Genera el libro unificado exclusivo para ContaSOL con hojas IVR e IVS
 */
export function generateContaSolWorkbook(emitidas: Invoice[], recibidas: Invoice[]): Buffer {
  const wb = XLSX.utils.book_new();
  
  const dataIVR = mapContaSolIVR(emitidas);
  const wsIVR = XLSX.utils.json_to_sheet(dataIVR);
  XLSX.utils.book_append_sheet(wb, wsIVR, 'IVR');

  const dataIVS = mapContaSolIVS(recibidas);
  const wsIVS = XLSX.utils.json_to_sheet(dataIVS);
  XLSX.utils.book_append_sheet(wb, wsIVS, 'IVS');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
}

/**
 * Genera el texto de instrucciones paso a paso para la asesoría sobre cómo importar en ContaSOL
 */
export function generateContaSolInstructionsTxt(ano: number, trimestre: number): string {
  const periodoLabel = trimestre === 0 ? `Ejercicio Completo ${ano}` : `${ano} - Trimestre ${trimestre} (T${trimestre})`;
  return `======================================================================
INSTRUCCIONES DE IMPORTACIÓN DIRECTA EN CONTASOL (SOFTWARE DELSOL)
Periodo: ${periodoLabel}
======================================================================

Este directorio contiene los ficheros preparados con la estructura nativa
requerida por ContaSOL para importar los libros fiscales de IVA a 1 clic:

ARCHIVOS INCLUIDOS:
-------------------
1. IVR.xlsx:
   Libro de IVA Repercutido (Facturas Emitidas / Ventas).
   Incluye: Fechas en DD/MM/AAAA, CIF cliente, bases, cuotas, cuenta de cliente
   (430.0), cuenta de ventas (705.0) y cuenta de IVA Repercutido (477.0).

2. IVS.xlsx:
   Libro de IVA Soportado (Facturas Recibidas / Compras y Gastos).
   Incluye: Fechas en DD/MM/AAAA, CIF proveedor, bases, cuotas, cuentas de proveedor
   (400.0/410.0), cuentas de gasto según categoría (628/629/623/600), cuenta de IVA (472.0)
   y marca de deducibilidad fiscal (S/N).

3. ContaSOL_Libros_IVA_${ano}_${trimestre === 0 ? 'Anual' : `T${trimestre}`}.xlsx:
   Libro conjunto con ambas hojas (IVR e IVS) en un único archivo.

PASOS PARA IMPORTAR EN CONTASOL:
--------------------------------
1. Abre tu empresa y ejercicio correspondiente en ContaSOL.
2. Ve a la solapa superior "Utilidades".
3. En el grupo "Importaciones", despliega el botón "Archivos" y selecciona:
   ".XLSX / .XLS (utilizando Microsoft Office Excel)".
4. Marca la casilla "Libro de I.V.A. Repercutido" y selecciona el archivo 'IVR.xlsx'.
5. Marca la casilla "Libro de I.V.A. Soportado" y selecciona el archivo 'IVS.xlsx'.
6. Haz clic en el botón "Comprobar ficheros" para validar la estructura.
7. Pulsa en "Aceptar" para realizar el volcado masivo en segundos.

NOTA SOBRE LOS JUSTIFICANTES ORIGINALES EN PDF:
-----------------------------------------------
Los justificantes en PDF originales de cada factura se encuentran en las
carpetas adyacentes '01_Facturas_Emitidas_Ingresos/' y '02_Facturas_Recibidas_Gastos/',
ordenados y nombrados con la estructura oficial: Fecha_NIF_NumeroFactura_RazonSocial.pdf.
======================================================================
`;
}
