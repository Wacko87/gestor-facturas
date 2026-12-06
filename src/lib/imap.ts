import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import fs from 'fs';
import path from 'path';
import { getSettings, createInvoice, checkDuplicateInvoice, getProcessedInboxUids, recordProcessedInboxEmail } from './db';
import { extractInvoiceWithGemini } from './ai';
import { BusinessSettings, Invoice } from './types';

export interface ImapTestResult {
  success: boolean;
  message: string;
  mailboxes?: string[];
}

export interface ImapSyncResult {
  success: boolean;
  folderScanned: string;
  scannedEmails: number;
  invoicesCreated: Invoice[];
  duplicatesSkipped: number;
  errors: string[];
  hasMore?: boolean;
  remainingCount?: number;
}

function messageMightHavePdf(part: any): boolean {
  if (!part) return true; // If unknown structure, treat as possible PDF to be safe
  const type = (part.type || '').toLowerCase();
  const name = (
    part.parameters?.name ||
    part.dispositionParameters?.filename ||
    ''
  ).toLowerCase();

  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    return true;
  }

  if (Array.isArray(part.childNodes)) {
    return part.childNodes.some(messageMightHavePdf);
  }

  return false;
}

export function getImapConfig(customConfig?: Partial<BusinessSettings>) {
  const settings = getSettings();
  const host = customConfig?.imap_host || settings.imap_host || process.env.IMAP_HOST;
  const port = customConfig?.imap_port || settings.imap_port || (process.env.IMAP_PORT ? Number(process.env.IMAP_PORT) : 993);
  const user = customConfig?.imap_user || settings.imap_user || process.env.IMAP_USER;
  const rawPass = customConfig?.imap_pass;
  const pass = (rawPass && !rawPass.includes('•••') && rawPass !== '••••••••')
    ? rawPass
    : (settings.imap_pass || process.env.IMAP_PASS);
  const secure = customConfig?.imap_secure !== undefined 
    ? customConfig.imap_secure 
    : (settings.imap_secure !== undefined ? settings.imap_secure : true);
  const folder = customConfig?.imap_folder || settings.imap_folder || 'INBOX';

  if (!host || !user || !pass) {
    throw new Error('Configuración IMAP incompleta (faltan servidor, usuario o contraseña)');
  }

  return { host, port, user, pass, secure, folder };
}

export async function testImapConnection(customConfig?: Partial<BusinessSettings>): Promise<ImapTestResult> {
  let client: ImapFlow | null = null;
  try {
    const config = getImapConfig(customConfig);

    client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      logger: false,
    });

    await client.connect();
    const mailboxes = await client.list();
    const folderNames = mailboxes.map((m) => m.path);

    await client.logout();

    return {
      success: true,
      message: `Conexión IMAP establecida con éxito con ${config.host}. Carpetas detectadas: ${folderNames.slice(0, 5).join(', ')}${folderNames.length > 5 ? '...' : ''}`,
      mailboxes: folderNames,
    };
  } catch (err: any) {
    if (client) {
      try { await client.logout(); } catch {}
    }
    return {
      success: false,
      message: `Error de conexión IMAP: ${err.message}`,
    };
  }
}

export async function listImapFolders(customConfig?: Partial<BusinessSettings>): Promise<{
  success: boolean;
  folders: string[];
  message?: string;
}> {
  let client: ImapFlow | null = null;
  try {
    const config = getImapConfig(customConfig);
    client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      logger: false,
    });

    await client.connect();
    const mailboxes = await client.list();
    await client.logout();

    // Map paths and prioritize user-relevant folders
    const allPaths = mailboxes.map((m) => m.path);
    // Sort so custom user labels or Facturas appear first
    const sorted = allPaths.sort((a, b) => {
      const aLower = a.toLowerCase();
      const bLower = b.toLowerCase();
      if (aLower.includes('factura') || aLower.includes('invoice')) return -1;
      if (bLower.includes('factura') || bLower.includes('invoice')) return 1;
      if (aLower === 'inbox') return -1;
      if (bLower === 'inbox') return 1;
      return a.localeCompare(b);
    });

    return {
      success: true,
      folders: sorted,
    };
  } catch (err: any) {
    if (client) {
      try { await client.logout(); } catch {}
    }
    return {
      success: false,
      folders: ['INBOX'],
      message: err.message,
    };
  }
}

export async function syncInvoicesFromImap(
  customConfig?: Partial<BusinessSettings> & { 
    periodo?: 'desde_hoy' | 'no_leidos' | '30_dias' | '90_dias' | 'ano_actual' | 'todo';
    folder?: string;
    marcarLeidos?: boolean;
    forceRescan?: boolean;
  }
): Promise<ImapSyncResult> {
  const config = getImapConfig(customConfig);
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    logger: false,
  });

  const invoicesCreated: Invoice[] = [];
  const errors: string[] = [];
  let duplicatesSkipped = 0;
  let scannedEmails = 0;
  const requestedFolder = (customConfig?.folder || customConfig?.imap_folder || config.folder || 'INBOX').trim();
  let targetFolder = requestedFolder;

  try {
    await client.connect();
    
    // Smart mailbox locking: try requested folder, or find best match in list
    let lock: any = null;
    try {
      lock = await client.getMailboxLock(targetFolder);
    } catch (lockErr: any) {
      const list = await client.list();
      const match = list.find((m) => 
        m.path.toLowerCase() === requestedFolder.toLowerCase() ||
        m.name.toLowerCase() === requestedFolder.toLowerCase() ||
        m.path.toLowerCase().endsWith('/' + requestedFolder.toLowerCase())
      );
      if (match) {
        targetFolder = match.path;
        lock = await client.getMailboxLock(targetFolder);
      } else {
        const available = list.map((m) => m.path).filter((p) => !p.includes('Trash') && !p.includes('Spam'));
        throw new Error(`No se encontró la etiqueta o carpeta "${requestedFolder}" en tu correo. Etiquetas disponibles: ${available.slice(0, 10).join(', ')}`);
      }
    }

    let hasMore = false;
    let remainingCount = 0;

    try {
      // Determine search criteria based on user's selected period
      const periodo = customConfig?.periodo || '30_dias';
      let searchCriteria: any = {};

      if (periodo === 'desde_hoy') {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        searchCriteria = { since: today };
      } else if (periodo === 'no_leidos') {
        searchCriteria = { seen: false };
      } else if (periodo === '30_dias') {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        searchCriteria = { since: d };
      } else if (periodo === '90_dias') {
        const d = new Date();
        d.setDate(d.getDate() - 90);
        searchCriteria = { since: d };
      } else if (periodo === 'ano_actual') {
        const d = new Date(new Date().getFullYear(), 0, 1);
        searchCriteria = { since: d };
      } else if (periodo === 'todo') {
        searchCriteria = { all: true };
      } else {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        searchCriteria = { since: d };
      }

      // Fast search for message UIDs
      const rawUids = (await client.search(searchCriteria, { uid: true })) || [];
      const allUids: number[] = Array.isArray(rawUids) ? rawUids : [];

      // Get already processed message UIDs for this folder to prevent repeated Gemini OCR
      const processedUids = customConfig?.forceRescan ? new Set<number>() : getProcessedInboxUids(targetFolder);
      const pendingUids = allUids.filter((uid) => !processedUids.has(uid));

      // Process newest messages first (UIDs ascending -> reverse to descending)
      pendingUids.reverse();

      // Process in batches (max 12 messages per request) to comfortably stay well below proxy timeouts
      const BATCH_LIMIT = 12;
      const batchToProcess = pendingUids.slice(0, BATCH_LIMIT);
      hasMore = pendingUids.length > BATCH_LIMIT;
      remainingCount = Math.max(0, pendingUids.length - BATCH_LIMIT);

      for (const uid of batchToProcess) {
        scannedEmails++;

        let msgMeta: any = null;
        try {
          msgMeta = await client.fetchOne(uid, {
            uid: true,
            flags: true,
            envelope: true,
            bodyStructure: true,
          }, { uid: true });
        } catch (metaErr: any) {
          errors.push(`Error al obtener metadatos de email UID ${uid}: ${metaErr.message}`);
          continue;
        }

        if (!msgMeta) continue;

        // Fast skip if message doesn't have any PDF attachments based on MIME tree
        if (!messageMightHavePdf(msgMeta.bodyStructure)) {
          recordProcessedInboxEmail({
            folder: targetFolder,
            uid,
            message_id: msgMeta.envelope?.messageId,
            subject: msgMeta.envelope?.subject,
            status: 'no_invoice',
            invoices_count: 0,
          });
          continue;
        }

        // Message contains potential PDF attachment: download full raw email
        try {
          const fullMessage = await client.fetchOne(uid, { source: true }, { uid: true });
          if (!fullMessage || !fullMessage.source) continue;

          const parsed = await simpleParser(fullMessage.source);
          const pdfAttachments = (parsed.attachments || []).filter((att) => {
            const name = (att.filename || '').toLowerCase();
            const mime = (att.contentType || '').toLowerCase();
            return name.endsWith('.pdf') || mime === 'application/pdf';
          });

          if (pdfAttachments.length === 0) {
            recordProcessedInboxEmail({
              folder: targetFolder,
              uid,
              message_id: parsed.messageId || msgMeta.envelope?.messageId,
              subject: parsed.subject || msgMeta.envelope?.subject,
              status: 'no_invoice',
              invoices_count: 0,
            });
            continue;
          }

          let messageInvoicesCreated = 0;
          let messageDuplicates = 0;

          for (const att of pdfAttachments) {
            const buffer = att.content;
            const originalName = att.filename || `factura_email_${Date.now()}.pdf`;

            try {
              // 1. Extract invoice data with Gemini OCR
              const extracted = await extractInvoiceWithGemini(buffer, 'application/pdf');

              // 2. Check duplicate
              const dupCheck = checkDuplicateInvoice(
                extracted.emisor_cif,
                extracted.numero_factura,
                extracted.total
              );

              if (dupCheck.isDuplicate) {
                console.log(`[IMAP] Duplicado exacto omitido: ${extracted.emisor_cif} - ${extracted.numero_factura} (${extracted.total} €)`);
                duplicatesSkipped++;
                messageDuplicates++;
                continue;
              }

              if (dupCheck.isSimilar) {
                console.log(`[IMAP] Importando factura con importe coincidente (${extracted.total} €) pero número distinto (${extracted.numero_factura})`);
              }

              // 3. Save temporary file to uploads
              const uploadDir = path.join(process.cwd(), 'uploads');
              if (!fs.existsSync(uploadDir)) {
                fs.mkdirSync(uploadDir, { recursive: true });
              }
              const tempFileName = `${Date.now()}_email_${originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
              const tempFilePath = path.join(uploadDir, tempFileName);
              fs.writeFileSync(tempFilePath, buffer);

              // 4. Create invoice (automatically moved to organized storage hierarchy with cross-device EXDEV protection)
              const saved = createInvoice({
                tipo: extracted.tipo,
                numero_factura: extracted.numero_factura,
                fecha: extracted.fecha,
                fecha_vencimiento: extracted.fecha_vencimiento,
                trimestre: 1, // Auto-computed in createInvoice
                ano: 2026,
                emisor_nombre: extracted.emisor_nombre,
                emisor_cif: extracted.emisor_cif,
                receptor_nombre: extracted.receptor_nombre,
                receptor_cif: extracted.receptor_cif,
                concepto: extracted.concepto || parsed.subject || 'Factura recibida por email',
                categoria: extracted.categoria || 'Otros Gastos Deducibles',
                base_imponible: extracted.base_imponible,
                tipo_iva: extracted.tipo_iva,
                cuota_iva: extracted.cuota_iva,
                tipo_irpf: extracted.tipo_irpf,
                cuota_irpf: extracted.cuota_irpf,
                total: extracted.total,
                metodo_pago: extracted.metodo_pago || 'Domiciliación',
                estado_pago: 'pendiente',
                informada_asesoria: 0,
                deducibilidad: extracted.deducibilidad,
                motivo_deducibilidad: extracted.motivo_deducibilidad,
                archivo_nombre_original: originalName,
                archivo_ruta: tempFilePath,
                archivo_mime: 'application/pdf',
                items: extracted.items,
              });

              invoicesCreated.push(saved);
              messageInvoicesCreated++;
            } catch (ocrErr: any) {
              errors.push(`Error en adjunto "${originalName}" de "${parsed.from?.text || parsed.subject || 'email'}": ${ocrErr.message}`);
            }
            await new Promise((r) => setTimeout(r, 600));
          }

          // Record email status in processed_inbox_emails
          const finalStatus = messageInvoicesCreated > 0 
            ? 'imported' 
            : (messageDuplicates > 0 ? 'duplicate' : (errors.length > 0 ? 'error' : 'no_invoice'));

          recordProcessedInboxEmail({
            folder: targetFolder,
            uid,
            message_id: parsed.messageId || msgMeta.envelope?.messageId,
            subject: parsed.subject || msgMeta.envelope?.subject,
            status: finalStatus,
            invoices_count: messageInvoicesCreated,
          });

          // 5. Optionally mark message as read
          if (customConfig?.marcarLeidos) {
            try {
              await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
            } catch (flagErr) {
              console.error(`Error al marcar email UID ${uid} como leído:`, flagErr);
            }
          }
        } catch (msgErr: any) {
          errors.push(`Error al analizar email UID ${uid}: ${msgErr.message}`);
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();

    return {
      success: true,
      folderScanned: targetFolder,
      scannedEmails,
      invoicesCreated,
      duplicatesSkipped,
      errors,
      hasMore,
      remainingCount,
    };
  } catch (err: any) {
    if (client) {
      try { await client.logout(); } catch {}
    }
    return {
      success: false,
      folderScanned: targetFolder,
      scannedEmails,
      invoicesCreated,
      duplicatesSkipped,
      errors: [...errors, err.message],
    };
  }
}
