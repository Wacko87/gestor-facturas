import { NextRequest, NextResponse } from 'next/server';
import { getAllInvoices, getQuarterStats } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { generateGestoriaExcel } from '@/lib/excel';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : 0;

    const emitidas = getAllInvoices({ tipo: 'emitida', ano, trimestre });
    const recibidas = getAllInvoices({ tipo: 'recibida', ano, trimestre });
    const stats = getQuarterStats(ano, trimestre);

    const buffer = generateGestoriaExcel(emitidas, recibidas, stats, trimestre, ano);

    const filename = trimestre === 0
      ? `Libro_Registro_Facturas_Anual_${ano}.xlsx`
      : `Libro_Registro_Facturas_${ano}_T${trimestre}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error: any) {
    console.error('Error generando Excel:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al generar el Excel.') }, { status: 500 });
  }
}
