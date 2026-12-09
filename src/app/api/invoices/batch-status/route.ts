import { NextRequest, NextResponse } from 'next/server';
import { batchMarkInvoicesReported, markQuarterInvoicesReported } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const informada = body.informada !== false;

    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const count = batchMarkInvoicesReported(body.ids, informada);
      return NextResponse.json({
        success: true,
        count,
        message: `${count} factura(s) marcada(s) como ${informada ? 'informadas a la asesoría' : 'pendientes de informar'}.`,
      });
    }

    if (body.ano) {
      const ano = Number(body.ano);
      const trimestre = Number(body.trimestre || 0);
      const count = markQuarterInvoicesReported(ano, trimestre, informada);
      return NextResponse.json({
        success: true,
        count,
        message: `${count} factura(s) del periodo marcada(s) como ${informada ? 'informadas a la asesoría' : 'pendientes de informar'}.`,
      });
    }

    return NextResponse.json({ success: false, error: 'Parámetros insuficientes (ids o año requerido)' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error al actualizar estado en lote.') }, { status: 500 });
  }
}
