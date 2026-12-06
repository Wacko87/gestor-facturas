import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, AUTH_COOKIE_NAME } from '@/lib/auth-token';
import { getUserByUsername } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const check = await verifySessionToken(token);
  if (!check.valid || !check.username) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const user = getUserByUsername(check.username);
  if (!user) {
    return NextResponse.json({ authenticated: false, error: 'Usuario no encontrado' }, { status: 401 });
  }

  const currentVersion = user.token_version;
  if (check.version !== undefined && check.version < currentVersion) {
    return NextResponse.json({ authenticated: false, error: 'Sesión expirada o revocada por cambio de contraseña' }, { status: 401 });
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      id: user.id,
      username: user.username,
      isDefault: user.is_default,
    },
  });
}
