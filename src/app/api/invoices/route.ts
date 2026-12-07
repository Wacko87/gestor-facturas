import { NextRequest, NextResponse } from 'next/server';
import { getAllInvoices, getInvoicesPaginated, createInvoice, getQuarterStats, checkDuplicateInvoice } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { isAllowedInvoiceFilePath } from '@/lib/storage';
import { Invoice } from '@/lib/types';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const tipo = searchParams.get('tipo') || undefined;
    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : undefined;
    const estado_pago = searchParams.get('estado_pago') || undefined;
    const informada = searchParams.get('informada') || undefined;
    const deducibilidad = searchParams.get('deducibilidad') || undefined;
    const search = searchParams.get('search') || undefined;
    const pageParam = searchParams.get('page');
    const limitParam = searchParams.get('limit');

    const stats = getQuarterStats(ano, trimestre);

    if (pageParam !== null || limitParam !== null) {
      const page = pageParam ? Math.max(1, parseInt(pageParam, 10) || 1) : 1;
      const limit = limitParam ? Math.max(1, Math.min(100, parseInt(limitParam, 10) || 25)) : 25;
      const result = getInvoicesPaginated(
        { tipo, ano, trimestre, estado_pago, informada, deducibilidad, search },
        page,
        limit
      );

      return NextResponse.json({
        success: true,
        invoices: result.invoices,
        stats,
        pagination: {
          total: result.total,
          page: result.page,
          totalPages: result.totalPages,
          limit,
        },
      });
    }

    const invoices = getAllInvoices({ tipo, ano, trimestre, estado_pago, informada, deducibilidad, search });

    return NextResponse.json({ success: true, invoices, stats });
  } catch (error: any) {
    console.error('Error fetching invoices:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al obtener facturas.') }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;

    const body = await req.json();

    if (body.archivo_ruta && !isAllowedInvoiceFilePath(body.archivo_ruta)) {
      return NextResponse.json(
        { success: false, error: 'Ruta de archivo no permitida.' },
        { status: 400 }
      );
    }

    if (!body.numero_factura || !body.fecha || !body.emisor_nombre || !body.emisor_cif) {
      return NextResponse.json(
        { success: false, error: 'Faltan campos obligatorios (número, fecha, emisor o NIF)' },
        { status: 400 }
      );
    }

    // Validación numérica de importes, tipos impositivos y cantidades
    const numFields = ['base_imponible', 'cuota_iva', 'cuota_irpf', 'total'] as const;
    for (const f of numFields) {
      if (body[f] !== undefined && body[f] !== null) {
        const val = Number(body[f]);
        if (!Number.isFinite(val) || Math.abs(val) > 10_000_000) {
          return NextResponse.json(
            { success: false, error: `Importe fuera de rango válido en ${f}.` },
            { status: 400 }
          );
        }
      }
    }
    for (const pctField of ['tipo_iva', 'tipo_irpf'] as const) {
      if (body[pctField] !== undefined && body[pctField] !== null) {
        const pct = Number(body[pctField]);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          return NextResponse.json(
            { success: false, error: `Porcentaje inválido en ${pctField} (debe estar entre 0 y 100).` },
            { status: 400 }
          );
        }
      }
    }
    if (Array.isArray(body.items)) {
      for (const item of body.items) {
        const qty = Number(item?.cantidad ?? 1);
        const price = Number(item?.precio_unitario ?? 0);
        if (!Number.isFinite(qty) || Math.abs(qty) > 1_000_000 || !Number.isFinite(price) || Math.abs(price) > 10_000_000) {
          return NextResponse.json(
            { success: false, error: 'Cantidad o precio unitario fuera de rango válido en las líneas.' },
            { status: 400 }
          );
        }
      }
    }

    // Check duplicate warning unless bypassed
    if (!body.force_duplicate) {
      const dup = checkDuplicateInvoice(body.emisor_cif, body.numero_factura, Number(body.total) || 0);
      if (dup.isDuplicate) {
        return NextResponse.json(
          {
            success: false,
            isDuplicate: true,
            error: dup.reason,
            duplicate: dup.duplicate,
          },
          { status: 409 }
        );
      }
    }

    const newInvoice = createInvoice({
      tipo: body.tipo || 'recibida',
      numero_factura: body.numero_factura,
      fecha: body.fecha,
      fecha_vencimiento: body.fecha_vencimiento || body.fecha,
      trimestre: Number(body.trimestre) || 1,
      ano: Number(body.ano) || new Date().getFullYear(),
      emisor_nombre: body.emisor_nombre,
      emisor_cif: body.emisor_cif,
      receptor_nombre: body.receptor_nombre,
      receptor_cif: body.receptor_cif,
      concepto: body.concepto || '',
      categoria: body.categoria || 'Otros Gastos Deducibles',
      base_imponible: Number(body.base_imponible) || 0,
      tipo_iva: Number(body.tipo_iva) || 0,
      cuota_iva: Number(body.cuota_iva) || 0,
      tipo_irpf: Number(body.tipo_irpf) || 0,
      cuota_irpf: Number(body.cuota_irpf) || 0,
      total: Number(body.total) || 0,
      metodo_pago: body.metodo_pago || 'Transferencia',
      estado_pago: body.estado_pago || 'pendiente',
      informada_asesoria: body.informada_asesoria ? 1 : 0,
      fecha_informada: body.fecha_informada || null,
      deducibilidad: body.deducibilidad || 'total',
      motivo_deducibilidad: body.motivo_deducibilidad,
      archivo_nombre_original: body.archivo_nombre_original,
      archivo_ruta: body.archivo_ruta,
      archivo_mime: body.archivo_mime,
      ocr_raw: body.ocr_raw,
      items: body.items,
    });

    return NextResponse.json({ success: true, invoice: newInvoice }, { status: 201 });
  } catch (error: any) {
    console.error('Error creating invoice:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al crear la factura.') }, { status: 500 });
  }
}
