import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { getAllInvoices } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { resolveInvoiceFilePath } from '@/lib/storage';
import { Invoice } from '@/lib/types';

// A4 dimensions in PDF points
const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const IMAGE_MARGIN = 28;

function addFallbackNoticePage(mergedPdf: PDFDocument, font: any, boldFont: any, inv: Invoice, reason: string) {
  const page = mergedPdf.addPage([A4_WIDTH, A4_HEIGHT]);
  page.drawText('Eco Nutrición — Aviso de Factura', {
    x: 50,
    y: A4_HEIGHT - 80,
    size: 16,
    font: boldFont,
    color: rgb(0.06, 0.09, 0.16),
  });
  page.drawText(`Factura: ${inv.numero_factura || 'Sin número'} (${inv.tipo})`, {
    x: 50,
    y: A4_HEIGHT - 120,
    size: 12,
    font: boldFont,
  });
  page.drawText(`Fecha: ${inv.fecha || '-'}`, { x: 50, y: A4_HEIGHT - 142, size: 11, font });
  page.drawText(`Emisor: ${(inv.emisor_nombre || '-').slice(0, 70)}`, { x: 50, y: A4_HEIGHT - 164, size: 11, font });
  page.drawText(`Total: ${Number(inv.total || 0).toFixed(2)} EUR`, { x: 50, y: A4_HEIGHT - 186, size: 11, font });
  page.drawText(`Motivo: ${reason}`, {
    x: 50,
    y: A4_HEIGHT - 224,
    size: 10,
    font,
    color: rgb(0.7, 0.15, 0.15),
  });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const idsParam = searchParams.get('ids');
    const ids = idsParam
      ? idsParam.split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0)
      : undefined;
    const isCustomSelection = Array.isArray(ids) && ids.length > 0;

    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : 0;
    const soloPendientes = searchParams.get('solo_pendientes') === '1' || searchParams.get('solo_pendientes') === 'true';
    const tipo = searchParams.get('tipo') || undefined;
    const orden = searchParams.get('orden') === 'fecha' ? 'fecha' : 'tipo';

    // Por defecto, al imprimir pendientes sin filtro explícito de tipo, solo se incluyen recibidas
    const effectiveTipo = tipo && tipo !== 'todas' ? tipo : soloPendientes ? 'recibida' : undefined;

    let invoices = isCustomSelection
      ? getAllInvoices({ ids })
      : getAllInvoices({
          ano,
          trimestre: trimestre > 0 ? trimestre : undefined,
          tipo: effectiveTipo,
          impresa: soloPendientes ? '0' : undefined,
        });

    if (invoices.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No hay facturas que coincidan para generar el PDF de impresión.' },
        { status: 404 }
      );
    }

    // Sort: either Emitidas then Recibidas (each ascending by fecha), or purely chronological
    invoices = [...invoices].sort((a, b) => {
      if (orden === 'tipo' && a.tipo !== b.tipo) {
        return a.tipo === 'emitida' ? -1 : 1;
      }
      const cmpDate = (a.fecha || '').localeCompare(b.fecha || '');
      if (cmpDate !== 0) return cmpDate;
      return a.id - b.id;
    });

    const mergedPdf = await PDFDocument.create();
    const font = await mergedPdf.embedFont(StandardFonts.Helvetica);
    const boldFont = await mergedPdf.embedFont(StandardFonts.HelveticaBold);

    const includedIds: number[] = [];
    let skippedCount = 0;

    for (const inv of invoices) {
      const fullPath = resolveInvoiceFilePath(inv.archivo_ruta);
      if (!fullPath) {
        addFallbackNoticePage(mergedPdf, font, boldFont, inv, 'Archivo adjunto no encontrado en el almacén.');
        includedIds.push(inv.id);
        skippedCount += 1;
        continue;
      }

      const ext = path.extname(fullPath).toLowerCase();
      try {
        const fileBytes = fs.readFileSync(fullPath);

        if (ext === '.pdf') {
          const srcPdf = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
          const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
          copiedPages.forEach((p) => mergedPdf.addPage(p));
          includedIds.push(inv.id);
        } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          const img = ext === '.png'
            ? await mergedPdf.embedPng(fileBytes)
            : await mergedPdf.embedJpg(fileBytes);
          const maxW = A4_WIDTH - IMAGE_MARGIN * 2;
          const maxH = A4_HEIGHT - IMAGE_MARGIN * 2;
          const scale = Math.min(maxW / img.width, maxH / img.height, 1);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const page = mergedPdf.addPage([A4_WIDTH, A4_HEIGHT]);
          page.drawImage(img, {
            x: (A4_WIDTH - drawW) / 2,
            y: (A4_HEIGHT - drawH) / 2,
            width: drawW,
            height: drawH,
          });
          includedIds.push(inv.id);
        } else {
          addFallbackNoticePage(
            mergedPdf,
            font,
            boldFont,
            inv,
            `Formato ${ext || 'desconocido'} no incrustable automáticamente. Imprime el archivo original desde la ficha.`
          );
          includedIds.push(inv.id);
          skippedCount += 1;
        }
      } catch (err) {
        console.error(`Error incrustando factura ID ${inv.id} en PDF de impresión:`, err);
        addFallbackNoticePage(
          mergedPdf,
          font,
          boldFont,
          inv,
          'No se pudo leer o descifrar el archivo PDF/imagen adjunto.'
        );
        includedIds.push(inv.id);
        skippedCount += 1;
      }
    }

    const pdfBytes = await mergedPdf.save();
    const label = isCustomSelection
      ? `seleccion_${invoices.length}`
      : `${ano}_${trimestre > 0 ? `${trimestre}T` : 'anual'}${soloPendientes ? '_pendientes' : ''}`;

    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="facturas_imprimir_${label}.pdf"`,
        'X-Included-Invoice-Ids': includedIds.join(','),
        'X-Included-Count': String(includedIds.length),
        'X-Skipped-Count': String(skippedCount),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al generar el PDF unificado de impresión.') },
      { status: 500 }
    );
  }
}
