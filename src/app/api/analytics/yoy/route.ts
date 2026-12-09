import { NextRequest, NextResponse } from 'next/server';
import { getSubscriptionPriceAlerts, getYearOverYearComparison } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const anoActual = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const anoAnterior = searchParams.get('anoAnterior') ? Number(searchParams.get('anoAnterior')) : anoActual - 1;

    const subscriptionAlerts = getSubscriptionPriceAlerts(anoActual);
    const yoy = getYearOverYearComparison(anoActual, anoAnterior);

    return NextResponse.json({
      success: true,
      subscriptionAlerts,
      yoy,
    });
  } catch (error: any) {
    console.error('Error fetching YoY & Subscription data:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno en analíticas.') }, { status: 500 });
  }
}
