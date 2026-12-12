import { NextRequest, NextResponse } from 'next/server';
import { batchMarkInvoicesPrinted, markQuarterInvoicesPrinted } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const impresa = body.impresa !== false;

    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const count = batchMarkInvoicesPrinted(body.ids, impresa);
      return NextResponse.json({
        success: true,
        count,
        message: `${count} factura(s) marcada(s) como ${impresa ? 'impresas' : 'pendientes de imprimir'}.`,
      });
    }

    if (body.ano) {
      const ano = Number(body.ano);
      const trimestre = Number(body.trimestre || 0);
      const count = markQuarterInvoicesPrinted(ano, trimestre, impresa);
      return NextResponse.json({
        success: true,
        count,
        message: `${count} factura(s) del periodo marcada(s) como ${impresa ? 'impresas' : 'pendientes de imprimir'}.`,
      });
    }

    return NextResponse.json({ success: false, error: 'Parámetros insuficientes (ids o año requerido)' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al actualizar estado de impresión en lote.') },
      { status: 500 }
    );
  }
}
