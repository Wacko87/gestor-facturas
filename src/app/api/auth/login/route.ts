import { NextRequest, NextResponse } from 'next/server';
import { verifyCredentials, createSessionToken, getStoredAuthTokenVersion, AUTH_COOKIE_NAME, logSecurityEvent } from '@/lib/auth';
import { checkLoginRateLimit, recordFailedLogin, resetLoginRateLimit } from '@/lib/rate-limit';

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'local-client';
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rateCheck = checkLoginRateLimit(ip);

    if (!rateCheck.allowed) {
      logSecurityEvent('login_ip_rate_limited', { ip });
      return NextResponse.json(
        {
          success: false,
          error: `Has superado el límite de intentos fallidos. Por seguridad, tu acceso está bloqueado durante ${rateCheck.retryAfterSeconds || 60} segundos.`,
        },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { username, password, website } = body;
    const userKey = typeof username === 'string' && username.trim() ? `login_user_${username.trim().toLowerCase()}` : null;
    if (userKey) {
      const userRate = checkLoginRateLimit(userKey, 8, 15 * 60 * 1000);
      if (!userRate.allowed) {
        logSecurityEvent('login_user_rate_limited', { ip, username: username.trim() });
        return NextResponse.json(
          {
            success: false,
            error: `Demasiados intentos fallidos para este usuario. Espera ${userRate.retryAfterSeconds || 60} segundos.`,
          },
          { status: 429 }
        );
      }
    }

    // Protección anti-bots (honeypot): si un bot rellena el campo oculto, rechazar
    if (typeof website === 'string' && website.trim().length > 0) {
      recordFailedLogin(ip);
      return NextResponse.json(
        { success: false, error: 'Solicitud rechazada por verificación de seguridad.' },
        { status: 400 }
      );
    }

    if (!username || !password) {
      return NextResponse.json(
        { success: false, error: 'Por favor, introduce el usuario y la contraseña.' },
        { status: 400 }
      );
    }

    const check = verifyCredentials(username, password);
    if (!check.success || !check.username) {
      const failInfo = recordFailedLogin(ip);
      if (userKey) recordFailedLogin(userKey, 8, 15 * 60 * 1000);
      logSecurityEvent('login_failed', { ip, username: String(username).trim(), blocked: failInfo.isBlocked });
      const remainingMsg = failInfo.isBlocked
        ? ` Acceso bloqueado durante ${failInfo.retryAfterSeconds} segundos.`
        : ` Te quedan ${failInfo.remainingAttempts} intento(s) antes del bloqueo temporal.`;

      return NextResponse.json(
        {
          success: false,
          error: (check.error || 'Usuario o contraseña incorrectos.') + remainingMsg,
        },
        { status: 401 }
      );
    }

    resetLoginRateLimit(ip);
    if (userKey) resetLoginRateLimit(userKey);

    const token = await createSessionToken(check.username, undefined, check.tokenVersion || getStoredAuthTokenVersion(check.username));
    const response = NextResponse.json({
      success: true,
      user: { username: check.username },
    });

    const isHttps =
      req.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' ||
      req.nextUrl.protocol === 'https:';

    response.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 días
    });

    return response;
  } catch (error: any) {
    console.error('Error en /api/auth/login:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor al procesar la autenticación.' },
      { status: 500 }
    );
  }
}
