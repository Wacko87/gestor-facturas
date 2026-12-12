import path from 'path';
import { PassThrough } from 'stream';
import * as archiverModule from 'archiver';
import {
  getAllInvoices,
  getQuarterStats,
  getSettings,
  calculateInvoicesStats,
} from './db';
import {
  generateGestoriaExcel,
  generateContaSolIVR,
  generateContaSolIVS,
  generateContaSolWorkbook,
  generateContaSolInstructionsTxt,
} from './excel';
import { resolveInvoiceFilePath } from './storage';
import type { BusinessSettings, Invoice, QuarterStats } from './types';

/**
 * Tolerance wrapper around archiver's multiple export shapes (named
 * `ZipArchive`, CJS default factory, or callable default).
 */
function createZipArchive(options?: any) {
  const mod: any = archiverModule;
  if (typeof mod.ZipArchive === 'function') {
    return new mod.ZipArchive(options);
  }
  if (typeof mod.default === 'function') {
    return mod.default('zip', options);
  }
  if (typeof mod === 'function') {
    return mod('zip', options);
  }
  throw new Error('No se pudo inicializar ZipArchive');
}

export type ExportSummaryVariant = 'email' | 'route';

export interface ExportPackageOptions {
  /**
   * `email` keeps the short `Resumen_Fiscal.txt` attached by `sendQuarterEmail`;
   * `route` keeps the detailed `Resumen_Fiscal_Asesoria.txt` served by the ZIP
   * download endpoint. Both are rendered by the same generator below.
   */
  summaryVariant?: ExportSummaryVariant;
}

export interface ExportPackageResult {
  buffer: Buffer;
  filename: string;
  excelFileName: string;
  emitidas: Invoice[];
  recibidas: Invoice[];
  stats: QuarterStats;
}

const RESOURCE_INVALID_CHARS = /[\/\\?%*:|"<>]/g;

/** Same filename sanitizer used by both historical ZIP builders. */
function sanitizeEntryName(value: string | null | undefined): string {
  return (value || '').replace(RESOURCE_INVALID_CHARS, '_').trim();
}

function excelFileNameFor(
  isCustomSelection: boolean,
  trimestre: number,
  ano: number
): string {
  const today = new Date().toISOString().split('T')[0];
  if (isCustomSelection) {
    return `Libro_Registro_Facturas_Seleccionadas_${today}.xlsx`;
  }
  return trimestre === 0
    ? `Libro_Registro_Facturas_Anual_${ano}.xlsx`
    : `Libro_Registro_Facturas_${ano}_T${trimestre}.xlsx`;
}

function zipFileNameFor(
  isCustomSelection: boolean,
  trimestre: number,
  ano: number,
  invoiceCount: number
): string {
  if (isCustomSelection) {
    const today = new Date().toISOString().split('T')[0];
    return `Paquete_Facturas_Seleccionadas_${today}_(${invoiceCount}_facturas).zip`;
  }
  return trimestre === 0
    ? `Paquete_Fiscal_Asesoria_Anual_${ano}.zip`
    : `Paquete_Fiscal_Asesoria_${ano}_T${trimestre}.zip`;
}

/** Single generator for every `Resumen_Fiscal*.txt` the ZIP can contain. */
function buildResumenFiscalTxt(params: {
  variant: ExportSummaryVariant;
  settings: BusinessSettings;
  emitidas: Invoice[];
  recibidas: Invoice[];
  stats: QuarterStats;
  ano: number;
  trimestre: number;
  isCustomSelection: boolean;
  excelFileName: string;
}): { name: string; content: string } {
  const {
    variant,
    settings,
    emitidas,
    recibidas,
    stats,
    ano,
    trimestre,
    isCustomSelection,
    excelFileName,
  } = params;

  if (variant === 'email') {
    const periodoTitle = isCustomSelection
      ? `Selección Personalizada de ${emitidas.length + recibidas.length} Facturas`
      : trimestre > 0 ? `T${trimestre} ${ano}` : `Anual ${ano}`;

    const content = `RESUMEN DE FACTURAS PARA ASESORÍA
Titular: ${settings.nombre_titular} (NIF: ${settings.cif_titular})
Periodo / Selección: ${periodoTitle}
Total Facturas: ${emitidas.length + recibidas.length} (${emitidas.length} emitidas / ${recibidas.length} recibidas)
Ingresos: ${stats.total_ingresos_total.toFixed(2)} € (Base: ${stats.total_ingresos_base.toFixed(2)} €, IVA: ${stats.total_ingresos_iva.toFixed(2)} €)
Gastos:   ${stats.total_gastos_total.toFixed(2)} € (Base: ${stats.total_gastos_base.toFixed(2)} €, IVA: ${stats.total_gastos_iva.toFixed(2)} €)
Previsión IVA (Modelo 303): ${stats.balance_iva.toFixed(2)} € (${stats.balance_iva > 0 ? 'A pagar' : 'A compensar'})
`;
    return { name: 'Resumen_Fiscal.txt', content };
  }

  const periodoLabel = isCustomSelection
    ? `Selección Personalizada de ${emitidas.length + recibidas.length} Facturas`
    : (trimestre === 0 ? `Ejercicio Completo ${ano}` : `${ano} - Trimestre ${trimestre} (T${trimestre})`);
  const contasolSuffix = isCustomSelection
    ? 'Seleccionadas'
    : (trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`);

  const content = `========================================================
PAQUETE DE FACTURAS PARA ASESORÍA / GESTORÍA
========================================================
Titular: ${settings.nombre_titular || 'Autónomo / Empresa'}
CIF/NIF: ${settings.cif_titular || '-'}
Periodo / Selección: ${periodoLabel}
Generado el: ${new Date().toLocaleString('es-ES')}

--------------------------------------------------------
1. VENTAS / INGRESOS (Facturas Emitidas)
--------------------------------------------------------
- Total Facturas Emitidas: ${stats.num_emitidas}
- Base Imponible Total:    ${stats.total_ingresos_base.toFixed(2)} €
- IVA Repercutido Cobrado: ${stats.total_ingresos_iva.toFixed(2)} €
- Retenciones IRPF:        ${stats.total_ingresos_irpf.toFixed(2)} €
- Total Facturado:         ${stats.total_ingresos_total.toFixed(2)} €

--------------------------------------------------------
2. COMPRAS / GASTOS (Facturas Recibidas)
--------------------------------------------------------
- Total Facturas Recibidas: ${stats.num_recibidas}
- Base Imponible Total:     ${stats.total_gastos_base.toFixed(2)} €
- IVA Soportado Deducible:  ${stats.total_gastos_iva.toFixed(2)} €
- Retenciones Practicadas:  ${stats.total_gastos_irpf.toFixed(2)} €
- Total Gastos:             ${stats.total_gastos_total.toFixed(2)} €

--------------------------------------------------------
3. LIQUIDACIÓN ESTIMADA
--------------------------------------------------------
- Resultado Neto del Periodo: ${stats.resultado_neto.toFixed(2)} €
- Balance IVA (Modelo 303):   ${stats.balance_iva.toFixed(2)} €
  (${stats.balance_iva > 0 ? 'A INGRESAR / A PAGAR' : stats.balance_iva < 0 ? 'A COMPENSAR / A FAVOR' : 'SALDO CERO'})

--------------------------------------------------------
CONTENIDO DEL PAQUETE:
- ${excelFileName} (Libro oficial de registro contable con hojas de Ingresos, Gastos y Resumen)
- Carpeta 'ContaSOL/':
  * IVR.xlsx (IVA Repercutido / Facturas Emitidas listo para importar en ContaSOL)
  * IVS.xlsx (IVA Soportado / Facturas Recibidas listo para importar en ContaSOL)
  * ContaSOL_Libros_IVA_${contasolSuffix}.xlsx (Libro conjunto)
  * INSTRUCCIONES_IMPORTACION_CONTASOL.txt (Guía paso a paso para la asesoría)
- Carpeta '01_Facturas_Emitidas_Ingresos/' (Todos los justificantes PDF con nomenclatura estándar)
- Carpeta '02_Facturas_Recibidas_Gastos/' (Todos los justificantes PDF con nomenclatura estándar)
========================================================
`;
  return { name: 'Resumen_Fiscal_Asesoria.txt', content };
}

/** Appends the ContaSOL import bundle (IVR, IVS, combined workbook, guide). */
function appendContaSolBundle(
  archive: any,
  params: {
    emitidas: Invoice[];
    recibidas: Invoice[];
    ano: number;
    trimestre: number;
    isCustomSelection: boolean;
  }
): void {
  const { emitidas, recibidas, ano, trimestre, isCustomSelection } = params;
  const suffix = isCustomSelection
    ? 'Seleccionadas'
    : (trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`);

  archive.append(generateContaSolIVR(emitidas), { name: 'ContaSOL/IVR.xlsx' });
  archive.append(generateContaSolIVS(recibidas), { name: 'ContaSOL/IVS.xlsx' });
  archive.append(generateContaSolWorkbook(emitidas, recibidas), {
    name: `ContaSOL/ContaSOL_Libros_IVA_${suffix}.xlsx`,
  });
  archive.append(generateContaSolInstructionsTxt(ano, trimestre), {
    name: 'ContaSOL/INSTRUCCIONES_IMPORTACION_CONTASOL.txt',
  });
}

/**
 * Attaches every resolvable invoice file to the archive under `folder`. Path
 * resolution and sandboxing are delegated to storage.resolveInvoiceFilePath.
 */
function appendInvoiceFiles(
  archive: any,
  invoices: Invoice[],
  folder: string,
  buildName: (invoice: Invoice, ext: string) => string
): void {
  for (const inv of invoices) {
    const fullPath = resolveInvoiceFilePath(inv.archivo_ruta);
    if (!fullPath) continue;
    const ext = path.extname(fullPath) || '.pdf';
    archive.file(fullPath, { name: `${folder}/${buildName(inv, ext)}` });
  }
}

/**
 * Builds the complete fiscal ZIP package in memory. Queries invoices/stats once
 * and returns everything callers need, so HTTP and email paths never duplicate
 * the same database work.
 */
export async function buildQuarterZipPackage(
  ano: number,
  trimestre: number,
  invoiceIds?: number[],
  options?: ExportPackageOptions
): Promise<ExportPackageResult> {
  const isCustomSelection = Array.isArray(invoiceIds) && invoiceIds.length > 0;
  const summaryVariant = options?.summaryVariant ?? 'route';

  const emitidas = isCustomSelection
    ? getAllInvoices({ ids: invoiceIds, tipo: 'emitida' })
    : getAllInvoices({ tipo: 'emitida', ano, trimestre });

  const recibidas = isCustomSelection
    ? getAllInvoices({ ids: invoiceIds, tipo: 'recibida' })
    : getAllInvoices({ tipo: 'recibida', ano, trimestre });

  const stats = isCustomSelection
    ? calculateInvoicesStats([...emitidas, ...recibidas], ano, trimestre)
    : getQuarterStats(ano, trimestre);

  const settings = getSettings();

  const excelFileName = excelFileNameFor(isCustomSelection, trimestre, ano);
  const excelBuffer = generateGestoriaExcel(emitidas, recibidas, stats, trimestre, ano);

  const archive = createZipArchive({ zlib: { level: 9 } });
  const passThrough = new PassThrough();
  archive.pipe(passThrough);

  archive.append(excelBuffer, { name: excelFileName });

  appendContaSolBundle(archive, { emitidas, recibidas, ano, trimestre, isCustomSelection });

  appendInvoiceFiles(
    archive,
    emitidas,
    '01_Facturas_Emitidas_Ingresos',
    (inv, ext) =>
      `${sanitizeEntryName(inv.fecha)}_${sanitizeEntryName(inv.receptor_cif || 'SIN_CIF')}_${sanitizeEntryName(inv.numero_factura)}_${sanitizeEntryName(inv.receptor_nombre || 'Cliente')}${ext}`
  );

  appendInvoiceFiles(
    archive,
    recibidas,
    '02_Facturas_Recibidas_Gastos',
    (inv, ext) =>
      `${sanitizeEntryName(inv.fecha)}_${sanitizeEntryName(inv.emisor_cif)}_${sanitizeEntryName(inv.numero_factura)}_${sanitizeEntryName(inv.emisor_nombre)}${ext}`
  );

  const summary = buildResumenFiscalTxt({
    variant: summaryVariant,
    settings,
    emitidas,
    recibidas,
    stats,
    ano,
    trimestre,
    isCustomSelection,
    excelFileName,
  });
  archive.append(summary.content, { name: summary.name });

  archive.finalize();

  const chunks: Buffer[] = [];
  for await (const chunk of passThrough) {
    chunks.push(Buffer.from(chunk));
  }

  return {
    buffer: Buffer.concat(chunks),
    filename: zipFileNameFor(
      isCustomSelection,
      trimestre,
      ano,
      emitidas.length + recibidas.length
    ),
    excelFileName,
    emitidas,
    recibidas,
    stats,
  };
}
