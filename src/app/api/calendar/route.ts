import { NextRequest, NextResponse } from 'next/server';
import { getCalendarEvents } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const tipo = searchParams.get('tipo') as 'emitida' | 'recibida' | null || undefined;
    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const mes = searchParams.get('mes') ? Number(searchParams.get('mes')) : undefined;

    const events = getCalendarEvents(tipo, ano, mes);

    // Summary counts
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const vencidas = events.filter((e) => e.vencida).length;
    const proximas7Dias = events.filter((e) => e.dias_restantes >= 0 && e.dias_restantes <= 7 && e.estado_pago === 'pendiente').length;
    const totalPendiente = events
      .filter((e) => e.estado_pago === 'pendiente')
      .reduce((sum, e) => sum + e.total, 0);

    return NextResponse.json({
      success: true,
      events,
      summary: {
        vencidas,
        proximas7Dias,
        totalPendiente: Number(totalPendiente.toFixed(2)),
      },
    });
  } catch (error: any) {
    console.error('Error fetching calendar events:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno en calendario.') }, { status: 500 });
  }
}
