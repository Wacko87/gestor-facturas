import { NextRequest, NextResponse } from 'next/server';
import { getAnalyticsData, getHuchaFiscal, getQuarterStats } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : undefined;

    const analytics = getAnalyticsData(ano);
    const hucha = getHuchaFiscal(ano, trimestre);
    const stats = getQuarterStats(ano, trimestre);

    return NextResponse.json({
      success: true,
      analytics,
      hucha,
      stats,
    });
  } catch (error: any) {
    console.error('Error fetching analytics:', error);
    return NextResponse.json({ success: false, error: 'Error interno al calcular la analítica.' }, { status: 500 });
  }
}
