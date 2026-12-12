import { NextRequest, NextResponse } from 'next/server';
import { 
  incrementPortalTokenVisits, 
  getAllInvoices, 
  getQuarterStats, 
  getSettings 
} from '@/lib/db';
import { verifyPortalAccess, safeErrorMessage } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const pinCookieName = `gestor_portal_pin_${token}`;
    const providedPin = req.headers.get('x-portal-pin') || req.cookies.get(pinCookieName)?.value;
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown-portal-client';

    const access = verifyPortalAccess({ token, providedPin, clientIp });
    if (!access.ok) {
      if (access.requiresPin && access.status === 403 && access.portalToken) {
        return NextResponse.json({
          success: true,
          requiresPin: true,
          authorized: false,
          nombre_gestor: access.portalToken.nombre_gestor,
          ano: access.portalToken.ano,
          trimestre: access.portalToken.trimestre,
          message: access.error,
        });
      }
      if (access.requiresPin) {
        return NextResponse.json({
          success: false,
          requiresPin: true,
          authorized: false,
          error: access.error,
        }, { status: access.status });
      }
      return NextResponse.json(
        { success: false, error: access.error },
        { status: access.status }
      );
    }

    const portalToken = access.portalToken;
    const hasPin = Boolean(portalToken.pin_code && portalToken.pin_code.trim().length > 0);

    // Authorized: increment visit counter
    incrementPortalTokenVisits(token);

    // Fetch invoices for that period
    const filters: { ano?: number; trimestre?: number } = { ano: portalToken.ano };
    if (portalToken.trimestre > 0) {
      filters.trimestre = portalToken.trimestre;
    }
    const invoices = getAllInvoices(filters);

    // Fetch stats
    const stats = getQuarterStats(portalToken.ano, portalToken.trimestre);

    // Fetch safe settings (only business public data, NO secrets)
    const rawSettings = getSettings();
    const safeSettings = {
      nombre_titular: rawSettings.nombre_titular || 'Autónomo / Empresa',
      cif_titular: rawSettings.cif_titular || '',
      email_titular: rawSettings.email_titular || '',
      regimen_iva: rawSettings.regimen_iva || 'General',
    };

    const response = NextResponse.json({
      success: true,
      requiresPin: false,
      authorized: true,
      tokenInfo: {
        token: portalToken.token,
        nombre_gestor: portalToken.nombre_gestor,
        ano: portalToken.ano,
        trimestre: portalToken.trimestre,
        fecha_expiracion: portalToken.fecha_expiracion,
        visitas: portalToken.visitas + 1,
      },
      settings: safeSettings,
      stats,
      invoices,
    });

    if (hasPin && providedPin) {
      const isHttps =
        req.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' ||
        req.nextUrl.protocol === 'https:';
      response.cookies.set({
        name: pinCookieName,
        value: providedPin.trim(),
        httpOnly: true,
        secure: isHttps,
        sameSite: 'lax',
        path: '/',
        maxAge: 24 * 60 * 60,
      });
    }

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al validar el enlace del portal') },
      { status: 500 }
    );
  }
}
