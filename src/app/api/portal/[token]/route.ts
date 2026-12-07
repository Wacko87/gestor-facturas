import { NextRequest, NextResponse } from 'next/server';
import { 
  getPortalToken, 
  incrementPortalTokenVisits, 
  getAllInvoices, 
  getQuarterStats, 
  getSettings 
} from '@/lib/db';
import { checkLoginRateLimit, recordFailedLogin, resetLoginRateLimit } from '@/lib/rate-limit';
import { logSecurityEvent, safeErrorMessage } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const portalToken = getPortalToken(token);

    if (!portalToken) {
      return NextResponse.json(
        { success: false, error: 'Enlace de acceso no válido o inexistente' },
        { status: 404 }
      );
    }

    if (!portalToken.activo) {
      return NextResponse.json(
        { success: false, error: 'Este enlace de acceso ha sido revocado por el titular' },
        { status: 403 }
      );
    }

    // Check expiration
    if (portalToken.fecha_expiracion) {
      const expDate = new Date(portalToken.fecha_expiracion);
      if (new Date() > expDate) {
        return NextResponse.json(
          { success: false, error: 'Este enlace de acceso ha caducado' },
          { status: 410 }
        );
      }
    }

    // Check PIN protection (header or HttpOnly cookie only — never URL query string)
    const hasPin = Boolean(portalToken.pin_code && portalToken.pin_code.trim().length > 0);
    const pinCookieName = `gestor_portal_pin_${token}`;
    const providedPin = req.headers.get('x-portal-pin') || req.cookies.get(pinCookieName)?.value;

    if (hasPin) {
      const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown-portal-client';
      const rateLimitKey = `portal_pin_${token}_${clientIp}`;
      const tokenRateLimitKey = `portal_pin_token_${token}`;

      // Check brute-force attempts by IP and by token (mitigates X-Forwarded-For spoofing)
      const rateLimit = checkLoginRateLimit(rateLimitKey, 5, 15 * 60 * 1000);
      const tokenRateLimit = checkLoginRateLimit(tokenRateLimitKey, 10, 15 * 60 * 1000);
      if (!rateLimit.allowed || !tokenRateLimit.allowed) {
        const retryAfter = Math.max(rateLimit.retryAfterSeconds || 0, tokenRateLimit.retryAfterSeconds || 0);
        logSecurityEvent('portal_pin_rate_limited', { ip: clientIp, tokenPrefix: token.slice(0, 6) });
        return NextResponse.json({
          success: false,
          requiresPin: true,
          authorized: false,
          error: `Demasiados intentos incorrectos de PIN. Por favor, espera ${retryAfter} segundos antes de volver a intentarlo.`,
        }, { status: 429 });
      }

      const expectedPin = portalToken.pin_code?.trim() || '';
      const actualPin = (providedPin || '').trim();
      let pinMatches = false;

      if (expectedPin.length > 0 && actualPin.length === expectedPin.length) {
        // Constant-time comparison to prevent timing attacks
        let diff = 0;
        for (let i = 0; i < expectedPin.length; i++) {
          diff |= expectedPin.charCodeAt(i) ^ actualPin.charCodeAt(i);
        }
        pinMatches = (diff === 0);
      }

      if (!pinMatches) {
        if (providedPin) {
          const failStatus = recordFailedLogin(rateLimitKey, 5, 15 * 60 * 1000);
          recordFailedLogin(tokenRateLimitKey, 10, 15 * 60 * 1000);
          logSecurityEvent('portal_pin_failed', { ip: clientIp, tokenPrefix: token.slice(0, 6), blocked: failStatus.isBlocked });
          return NextResponse.json({
            success: true,
            requiresPin: true,
            authorized: false,
            nombre_gestor: portalToken.nombre_gestor,
            ano: portalToken.ano,
            trimestre: portalToken.trimestre,
            message: failStatus.isBlocked
              ? 'Demasiados intentos fallidos. Bloqueado temporalmente durante 15 minutos.'
              : `Código PIN incorrecto. Intentos restantes: ${failStatus.remainingAttempts}`,
          });
        }

        return NextResponse.json({
          success: true,
          requiresPin: true,
          authorized: false,
          nombre_gestor: portalToken.nombre_gestor,
          ano: portalToken.ano,
          trimestre: portalToken.trimestre,
          message: 'Se requiere código PIN para acceder',
        });
      }

      // PIN was correct, reset rate limit
      resetLoginRateLimit(rateLimitKey);
      resetLoginRateLimit(tokenRateLimitKey);
    }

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
