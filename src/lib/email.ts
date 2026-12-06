import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { PassThrough } from 'stream';
import * as archiverModule from 'archiver';
import { 
  getSettings, 
  getAllInvoices, 
  getQuarterStats, 
  markQuarterInvoicesReported,
  calculateInvoicesStats,
  batchMarkInvoicesReported
} from './db';
import { 
  generateGestoriaExcel, 
  generateContaSolIVR, 
  generateContaSolIVS, 
  generateContaSolWorkbook, 
  generateContaSolInstructionsTxt 
} from './excel';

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

export function getMailerTransport() {
  const settings = getSettings();
  if (!settings.smtp_host || !settings.smtp_user || !settings.smtp_pass) {
    throw new Error('Servidor SMTP no configurado. Completa los datos en Configuración > Correo SMTP.');
  }

  const port = Number(settings.smtp_port) || 587;
  // In Nodemailer, secure MUST be true only for port 465 (direct SSL/TLS).
  // For port 587 (or 25), secure MUST be false (it connects plain and upgrades via STARTTLS).
  const isSecure = port === 465;

  return nodemailer.createTransport({
    host: settings.smtp_host,
    port: port,
    secure: isSecure,
    auth: {
      user: settings.smtp_user,
      pass: settings.smtp_pass,
    },
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
  });
}

export async function testSmtpConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const transporter = getMailerTransport();
    await transporter.verify();
    return { success: true, message: '¡Conexión SMTP exitosa! El servidor está listo para enviar correos.' };
  } catch (err: any) {
    return { success: false, message: `Error al conectar con el servidor SMTP: ${err.message}` };
  }
}

/**
 * Builds the ZIP buffer for the quarter or custom invoice selection in memory to attach to the email.
 */
export async function buildQuarterZipBuffer(
  ano: number, 
  trimestre: number,
  invoiceIds?: number[]
): Promise<{ buffer: Buffer; filename: string }> {
  const isCustomSelection = Array.isArray(invoiceIds) && invoiceIds.length > 0;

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

  const excelBuffer = generateGestoriaExcel(emitidas, recibidas, stats, trimestre, ano);
  const excelFileName = isCustomSelection
    ? `Libro_Registro_Facturas_Seleccionadas_${new Date().toISOString().split('T')[0]}.xlsx`
    : trimestre === 0
      ? `Libro_Registro_Facturas_Anual_${ano}.xlsx`
      : `Libro_Registro_Facturas_${ano}_T${trimestre}.xlsx`;

  const archive = createZipArchive({ zlib: { level: 9 } });
  const passThrough = new PassThrough();
  archive.pipe(passThrough);

  archive.append(excelBuffer, { name: excelFileName });

  // Archivos adicionales preparados para importación directa en ContaSOL (Software DELSOL)
  const contasolIVRBuffer = generateContaSolIVR(emitidas);
  const contasolIVSBuffer = generateContaSolIVS(recibidas);
  const contasolWorkbookBuffer = generateContaSolWorkbook(emitidas, recibidas);
  const contasolInstructions = generateContaSolInstructionsTxt(ano, trimestre);

  archive.append(contasolIVRBuffer, { name: 'ContaSOL/IVR.xlsx' });
  archive.append(contasolIVSBuffer, { name: 'ContaSOL/IVS.xlsx' });
  archive.append(contasolWorkbookBuffer, { 
    name: `ContaSOL/ContaSOL_Libros_IVA_${isCustomSelection ? 'Seleccionadas' : (trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`)}.xlsx` 
  });
  archive.append(contasolInstructions, { name: 'ContaSOL/INSTRUCCIONES_IMPORTACION_CONTASOL.txt' });

  const cleanStr = (s: string) => (s || '').replace(/[\/\\?%*:|"<>]/g, '_').trim();
  const storageDir = path.resolve(process.cwd(), 'storage');
  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  const isSafePath = (targetPath: string) => {
    const resolved = path.resolve(targetPath);
    return resolved.startsWith(storageDir) || resolved.startsWith(uploadsDir);
  };

  for (const inv of emitidas) {
    if (inv.archivo_ruta) {
      const fullPath = path.isAbsolute(inv.archivo_ruta) ? inv.archivo_ruta : path.join(process.cwd(), inv.archivo_ruta);
      if (isSafePath(fullPath) && fs.existsSync(fullPath)) {
        const ext = path.extname(fullPath) || '.pdf';
        const normalizedName = `${cleanStr(inv.fecha)}_${cleanStr(inv.receptor_cif || 'SIN_CIF')}_${cleanStr(inv.numero_factura)}_${cleanStr(inv.receptor_nombre || 'Cliente')}${ext}`;
        archive.file(fullPath, { name: `01_Facturas_Emitidas_Ingresos/${normalizedName}` });
      }
    }
  }

  for (const inv of recibidas) {
    if (inv.archivo_ruta) {
      const fullPath = path.isAbsolute(inv.archivo_ruta) ? inv.archivo_ruta : path.join(process.cwd(), inv.archivo_ruta);
      if (isSafePath(fullPath) && fs.existsSync(fullPath)) {
        const ext = path.extname(fullPath) || '.pdf';
        const normalizedName = `${cleanStr(inv.fecha)}_${cleanStr(inv.emisor_cif)}_${cleanStr(inv.numero_factura)}_${cleanStr(inv.emisor_nombre)}${ext}`;
        archive.file(fullPath, { name: `02_Facturas_Recibidas_Gastos/${normalizedName}` });
      }
    }
  }

  const periodoTitle = isCustomSelection
    ? `Selección Personalizada de ${emitidas.length + recibidas.length} Facturas`
    : trimestre > 0 ? `T${trimestre} ${ano}` : `Anual ${ano}`;

  const txtSummary = `RESUMEN DE FACTURAS PARA ASESORÍA
Titular: ${settings.nombre_titular} (NIF: ${settings.cif_titular})
Periodo / Selección: ${periodoTitle}
Total Facturas: ${emitidas.length + recibidas.length} (${emitidas.length} emitidas / ${recibidas.length} recibidas)
Ingresos: ${stats.total_ingresos_total.toFixed(2)} € (Base: ${stats.total_ingresos_base.toFixed(2)} €, IVA: ${stats.total_ingresos_iva.toFixed(2)} €)
Gastos:   ${stats.total_gastos_total.toFixed(2)} € (Base: ${stats.total_gastos_base.toFixed(2)} €, IVA: ${stats.total_gastos_iva.toFixed(2)} €)
Previsión IVA (Modelo 303): ${stats.balance_iva.toFixed(2)} € (${stats.balance_iva > 0 ? 'A pagar' : 'A compensar'})
`;
  archive.append(txtSummary, { name: 'Resumen_Fiscal.txt' });

  archive.finalize();

  const chunks: Buffer[] = [];
  for await (const chunk of passThrough) {
    chunks.push(Buffer.from(chunk));
  }
  const zipBuffer = Buffer.concat(chunks);

  const filename = isCustomSelection
    ? `Paquete_Facturas_Seleccionadas_${new Date().toISOString().split('T')[0]}_(${emitidas.length + recibidas.length}_facturas).zip`
    : trimestre === 0
      ? `Paquete_Fiscal_Asesoria_Anual_${ano}.zip`
      : `Paquete_Fiscal_Asesoria_${ano}_T${trimestre}.zip`;

  return { buffer: zipBuffer, filename };
}

export async function sendQuarterEmail(
  ano: number,
  trimestre: number,
  options?: {
    customSubject?: string;
    customBody?: string;
    markAsReported?: boolean;
    to?: string;
    sendCopy?: boolean;
    invoiceIds?: number[];
  }
): Promise<{ success: boolean; messageId: string; reportedCount: number; to: string }> {
  const settings = getSettings();
  const toEmail = (options?.to || settings.email_asesoria || '').trim();
  if (!toEmail) {
    throw new Error('No se ha indicado el email de la asesoría.');
  }

  const transporter = getMailerTransport();
  const isCustomSelection = Array.isArray(options?.invoiceIds) && options.invoiceIds.length > 0;

  const emitidas = isCustomSelection 
    ? getAllInvoices({ ids: options!.invoiceIds, tipo: 'emitida' })
    : getAllInvoices({ tipo: 'emitida', ano, trimestre });

  const recibidas = isCustomSelection 
    ? getAllInvoices({ ids: options!.invoiceIds, tipo: 'recibida' })
    : getAllInvoices({ tipo: 'recibida', ano, trimestre });

  const stats = isCustomSelection
    ? calculateInvoicesStats([...emitidas, ...recibidas], ano, trimestre)
    : getQuarterStats(ano, trimestre);

  const { buffer: zipBuffer, filename: zipFileName } = await buildQuarterZipBuffer(
    ano, 
    trimestre, 
    options?.invoiceIds
  );

  const periodoLabel = isCustomSelection
    ? `Selección Personalizada (${emitidas.length + recibidas.length} facturas)`
    : trimestre > 0 ? `Trimestre ${trimestre} (T${trimestre}) de ${ano}` : `Ejercicio Completo ${ano}`;

  const subject = options?.customSubject || (
    isCustomSelection
      ? `Facturas Seleccionadas (${emitidas.length + recibidas.length} facturas) - ${settings.nombre_titular || 'Autónomo'}`
      : `Facturas y Cierre Fiscal ${periodoLabel} - ${settings.nombre_titular || 'Autónomo'}`
  );

  const defaultText = `Estimado/a ${settings.nombre_asesor || 'Asesoría'},

Adjunto remito las facturas y justificantes correspondientes a ${periodoLabel} para la presentación y liquidación contable.

RESUMEN CONTABLE:
---------------------------------------------
1. INGRESOS (Ventas / Emitidas):
   - Facturas emitidas: ${stats.num_emitidas}
   - Base Imponible: ${stats.total_ingresos_base.toFixed(2)} €
   - IVA Repercutido Cobrado: ${stats.total_ingresos_iva.toFixed(2)} €
   - Retenciones IRPF: ${stats.total_ingresos_irpf.toFixed(2)} €
   - Total Facturado: ${stats.total_ingresos_total.toFixed(2)} €

2. GASTOS (Compras / Recibidas):
   - Facturas recibidas: ${stats.num_recibidas}
   - Base Imponible Deducible: ${stats.total_gastos_base.toFixed(2)} €
   - IVA Soportado: ${stats.total_gastos_iva.toFixed(2)} €
   - Total Gastos: ${stats.total_gastos_total.toFixed(2)} €

3. ESTIMACIÓN MODELO 303:
   - Rendimiento Neto: ${stats.resultado_neto.toFixed(2)} €
   - Saldo IVA: ${stats.balance_iva.toFixed(2)} € (${stats.balance_iva > 0 ? 'A pagar a Hacienda' : 'A compensar'})
---------------------------------------------

En el archivo adjunto (${zipFileName}) encontrarás:
- El Libro de Registro de Facturas en Excel (.xlsx) con hojas completas de Ingresos, Gastos y Resumen Fiscal.
- Carpeta 'ContaSOL/': Ficheros 'IVR.xlsx' (Ventas) e 'IVS.xlsx' (Gastos) con estructura nativa de importación directa a 1 clic en ContaSOL (Software DELSOL).
- Carpetas '01_Facturas_Emitidas_Ingresos/' y '02_Facturas_Recibidas_Gastos/': Con todos los justificantes en PDF originales ordenados y renombrados (Fecha_CIF_Numero_Proveedor.pdf).

Quedo a tu disposición ante cualquier duda o requerimiento.

Atentamente,
${settings.nombre_titular}
${settings.cif_titular ? `NIF/CIF: ${settings.cif_titular}` : ''}`;

  const textBody = options?.customBody || defaultText;

  const mailOptions = {
    from: `"${settings.nombre_titular || 'Gestor de Facturas'}" <${settings.smtp_user}>`,
    to: toEmail,
    cc: (options?.sendCopy !== false && settings.email_titular) ? settings.email_titular : undefined,
    subject: subject,
    text: textBody,
    attachments: [
      {
        filename: zipFileName,
        content: zipBuffer,
        contentType: 'application/zip',
      },
    ],
  };

  const info = await transporter.sendMail(mailOptions);

  let reportedCount = 0;
  if (options?.markAsReported !== false) {
    if (isCustomSelection) {
      reportedCount = batchMarkInvoicesReported(options!.invoiceIds!, true);
    } else {
      reportedCount = markQuarterInvoicesReported(ano, trimestre, true);
    }
  }

  return {
    success: true,
    messageId: info.messageId,
    reportedCount,
    to: toEmail,
  };
}
