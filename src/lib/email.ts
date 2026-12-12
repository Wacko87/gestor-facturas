import nodemailer from 'nodemailer';
import {
  getSettings,
  markQuarterInvoicesReported,
  batchMarkInvoicesReported,
} from './db';
import { buildQuarterZipPackage } from './export-package';

/**
 * Builds the ZIP buffer for the quarter or custom invoice selection in memory to attach to the email.
 */
export async function buildQuarterZipBuffer(
  ano: number,
  trimestre: number,
  invoiceIds?: number[]
): Promise<{ buffer: Buffer; filename: string }> {
  const { buffer, filename } = await buildQuarterZipPackage(ano, trimestre, invoiceIds, {
    summaryVariant: 'email',
  });
  return { buffer, filename };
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

  // Single DB pass: the package builder returns the invoices and stats it used.
  const {
    buffer: zipBuffer,
    filename: zipFileName,
    emitidas,
    recibidas,
    stats,
  } = await buildQuarterZipPackage(ano, trimestre, options?.invoiceIds, {
    summaryVariant: 'email',
  });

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
