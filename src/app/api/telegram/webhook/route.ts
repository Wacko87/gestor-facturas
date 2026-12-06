import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getSettings, createInvoice } from '@/lib/db';
import { extractInvoiceWithGemini } from '@/lib/ai';
import { sendTelegramMessage, getTelegramFileBuffer, setTelegramWebhook, getTelegramWebhookInfo } from '@/lib/telegram';
import { verifySessionToken, AUTH_COOKIE_NAME } from '@/lib/auth-token';

export async function GET(req: NextRequest) {
  const tokenCookie = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  const session = tokenCookie ? await verifySessionToken(tokenCookie) : { valid: false };
  if (!session.valid) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  const settings = getSettings();
  if (!settings.telegram_bot_token) {
    return NextResponse.json({ ok: false, message: 'Telegram Bot Token no configurado aún en Ajustes' });
  }

  const info = await getTelegramWebhookInfo(settings.telegram_bot_token);
  return NextResponse.json({ ok: true, webhook_info: info });
}

export async function POST(req: NextRequest) {
  try {
    const settings = getSettings();
    const token = settings.telegram_bot_token;

    if (!token) {
      return NextResponse.json({ ok: false, error: 'Telegram no configurado' }, { status: 400 });
    }

    // Comprobación de seguridad 1: Secreto de webhook si está configurado en variables o settings
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || (settings as any).telegram_webhook_secret;
    const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token');
    if (webhookSecret) {
      if (incomingSecret !== webhookSecret) {
        return NextResponse.json({ ok: false, error: 'Acceso no autorizado al webhook' }, { status: 401 });
      }
    }

    const update = await req.json();
    const message = update?.message || update?.edited_message;

    if (!message) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const chatId = message.chat?.id;
    const fromId = message.from?.id;
    const fromName = message.from?.first_name || 'Usuario';

    // Comprobación de seguridad 2: Filtro de usuarios autorizados
    const rawAllowed = process.env.TELEGRAM_ALLOWED_USERS || (settings as any).telegram_allowed_users;
    if (rawAllowed) {
      const allowedList = String(rawAllowed).split(',').map((s: string) => s.trim()).filter(Boolean);
      const isAllowed = (chatId && allowedList.includes(String(chatId))) || (fromId && allowedList.includes(String(fromId)));
      if (!isAllowed) {
        if (chatId) {
          await sendTelegramMessage(token, chatId, '⛔ <b>Acceso no autorizado</b>\n\nEste bot es privado y solo procesa facturas del titular autorizado.');
        }
        return NextResponse.json({ ok: false, error: 'Usuario de Telegram no autorizado' }, { status: 403 });
      }
    } else if (!webhookSecret) {
      console.warn('[Telegram Webhook] Rechazando mensaje: No se ha configurado TELEGRAM_WEBHOOK_SECRET ni TELEGRAM_ALLOWED_USERS.');
      return NextResponse.json({ ok: false, error: 'Webhook no configurado de forma segura.' }, { status: 403 });
    }

    // Handle /start or text commands
    if (message.text && message.text.startsWith('/start')) {
      const welcome = `👋 <b>¡Hola ${fromName}!</b>\n\n` +
        `Soy el bot de tu <b>Gestor de Facturas</b>.\n\n` +
        `📸 Envíame cualquier <b>foto de un ticket de caja</b> o un <b>archivo PDF de factura</b> desde tu móvil.\n\n` +
        `⚡ La IA (Gemini) extraerá al instante:\n` +
        `• Proveedor y CIF\n` +
        `• Fecha y Vencimiento\n` +
        `• Base imponible, IVA e IRPF\n` +
        `• Desglose de productos o consumiciones\n` +
        `• Semáforo de deducibilidad (IVA 100% vs ticket simplificado)\n\n` +
        `🗂️ Y lo archivará automáticamente en el disco/share de Unraid en su carpeta correspondiente.`;

      await sendTelegramMessage(token, chatId, welcome);
      return NextResponse.json({ ok: true });
    }

    // Determine if photo or document
    let fileId: string | null = null;
    let originalName = 'ticket_movil.jpg';

    if (message.photo && message.photo.length > 0) {
      const bestPhoto = message.photo[message.photo.length - 1];
      fileId = bestPhoto.file_id;
      originalName = `ticket_tg_${Date.now()}.jpg`;
    } else if (message.document) {
      fileId = message.document.file_id;
      originalName = message.document.file_name || `doc_tg_${Date.now()}.pdf`;
    }

    if (!fileId) {
      if (message.text) {
        await sendTelegramMessage(token, chatId, 'Envía una <b>foto</b> o un archivo <b>PDF</b> de la factura para procesarla con la IA.');
      }
      return NextResponse.json({ ok: true });
    }

    // Notify user processing started
    await sendTelegramMessage(token, chatId, '🔍 <i>Analizando documento con Gemini IA y auditando deducibilidad...</i>');

    // Download file
    const fileData = await getTelegramFileBuffer(token, fileId);
    if (!fileData) {
      await sendTelegramMessage(token, chatId, '❌ No se pudo descargar el archivo desde Telegram. Por favor, reenvíalo.');
      return NextResponse.json({ ok: false });
    }

    // Extract invoice data with Gemini
    let extracted;
    try {
      extracted = await extractInvoiceWithGemini(fileData.buffer, fileData.mimeType);
    } catch (aiErr: any) {
      console.error('Error in Telegram OCR:', aiErr);
      await sendTelegramMessage(token, chatId, `⚠️ Error en extracción IA: ${aiErr.message || 'No se pudo leer el documento'}`);
      return NextResponse.json({ ok: false });
    }

    // Temporarily save file to disk
    const uploadDir = path.join(process.cwd(), 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const tempFileName = `${Date.now()}_${originalName.replace(/\s+/g, '_')}`;
    const tempFilePath = path.join(uploadDir, tempFileName);
    fs.writeFileSync(tempFilePath, fileData.buffer);

    // Save invoice to database (createInvoice automatically moves it to Option A storage hierarchy)
    const newInvoice = createInvoice({
      tipo: extracted.tipo,
      numero_factura: extracted.numero_factura,
      fecha: extracted.fecha,
      fecha_vencimiento: extracted.fecha_vencimiento,
      trimestre: 1, // calculated automatically by getQuarterFromDate in createInvoice
      ano: 2026,
      emisor_nombre: extracted.emisor_nombre,
      emisor_cif: extracted.emisor_cif,
      receptor_nombre: extracted.receptor_nombre,
      receptor_cif: extracted.receptor_cif,
      concepto: extracted.concepto,
      categoria: extracted.categoria,
      base_imponible: extracted.base_imponible,
      tipo_iva: extracted.tipo_iva,
      cuota_iva: extracted.cuota_iva,
      tipo_irpf: extracted.tipo_irpf,
      cuota_irpf: extracted.cuota_irpf,
      total: extracted.total,
      metodo_pago: extracted.metodo_pago,
      estado_pago: 'pendiente',
      informada_asesoria: 0,
      deducibilidad: extracted.deducibilidad,
      motivo_deducibilidad: extracted.motivo_deducibilidad,
      archivo_nombre_original: originalName,
      archivo_ruta: tempFilePath,
      archivo_mime: fileData.mimeType,
      items: extracted.items,
    });

    // Formatting response badge
    const semaforoIcon = extracted.deducibilidad === 'total' 
      ? '🟢 Deducible 100%' 
      : (extracted.deducibilidad === 'ticket_simplificado' ? '🟡 Ticket Simplificado (IVA No Deducible)' : '🟠 Deducible Parcial');

    let reply = `✅ <b>¡Factura registrada y archivada con éxito!</b>\n\n` +
      `🏢 <b>Emisor:</b> ${newInvoice.emisor_nombre} (${newInvoice.emisor_cif})\n` +
      `📄 <b>Nº Factura:</b> ${newInvoice.numero_factura}\n` +
      `📅 <b>Fecha:</b> ${newInvoice.fecha}\n` +
      `🏷️ <b>Categoría:</b> ${newInvoice.categoria}\n` +
      `💰 <b>Total:</b> <b>${newInvoice.total.toFixed(2)} €</b> (Base: ${newInvoice.base_imponible.toFixed(2)} € | IVA: ${newInvoice.cuota_iva.toFixed(2)} €)\n` +
      `🚦 <b>Semáforo Fiscal:</b> ${semaforoIcon}\n` +
      `ℹ️ <i>${newInvoice.motivo_deducibilidad || ''}</i>\n\n`;

    if (newInvoice.items && newInvoice.items.length > 0) {
      reply += `📦 <b>Líneas identificadas (${newInvoice.items.length}):</b>\n`;
      newInvoice.items.slice(0, 5).forEach((it) => {
        reply += `  • ${it.descripcion} (${it.cantidad}x): ${it.total_linea.toFixed(2)} €\n`;
      });
      if (newInvoice.items.length > 5) {
        reply += `  <i>... y ${newInvoice.items.length - 5} productos más</i>\n`;
      }
      reply += '\n';
    }

    reply += `📁 <b>Ubicación:</b> <code>${newInvoice.archivo_ruta}</code>\n` +
      `Status asesoría: ⏳ Pendiente de enviar al trimestre`;

    await sendTelegramMessage(token, chatId, reply);

    return NextResponse.json({ success: true, invoice: newInvoice });
  } catch (error: any) {
    console.error('Error handling Telegram webhook:', error);
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
