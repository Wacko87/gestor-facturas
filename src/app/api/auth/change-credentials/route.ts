import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, AUTH_COOKIE_NAME, createSessionToken } from '@/lib/auth-token';
import { getUserByUsername, verifyPassword, updateStoredCredentials } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(AUTH_COOKIE_NAME)?.value;
    if (!token) {
      return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
    }

    const session = await verifySessionToken(token);
    if (!session.valid || !session.username) {
      return NextResponse.json({ success: false, error: 'Sesión expirada' }, { status: 401 });
    }

    const body = await req.json();
    const { current_password, new_username, new_password, confirm_password } = body;

    const currentUser = getUserByUsername(session.username);
    if (!currentUser) {
      return NextResponse.json({ success: false, error: 'Usuario no encontrado' }, { status: 404 });
    }

    // Verify current password
    if (!current_password) {
      return NextResponse.json(
        { success: false, error: 'Debes introducir tu contraseña actual para realizar cambios.' },
        { status: 400 }
      );
    }

    const isCurrentValid = verifyPassword(current_password, currentUser.password_hash, currentUser.password_salt);
    if (!isCurrentValid) {
      return NextResponse.json(
        { success: false, error: 'La contraseña actual no es correcta.' },
        { status: 400 }
      );
    }

    // If changing password, verify new password matches confirmation
    if (new_password) {
      if (new_password.length < 4) {
        return NextResponse.json(
          { success: false, error: 'La nueva contraseña debe tener al menos 4 caracteres.' },
          { status: 400 }
        );
      }
      if (new_password !== confirm_password) {
        return NextResponse.json(
          { success: false, error: 'La nueva contraseña y su confirmación no coinciden.' },
          { status: 400 }
        );
      }
    }

    const updatedUsername = (new_username && new_username.trim().length > 0)
      ? new_username.trim()
      : currentUser.username;

    const result = updateStoredCredentials(currentUser.username, updatedUsername, new_password);

    // Re-issue fresh session token with the updated username and new version
    const freshToken = await createSessionToken(result.updatedUsername, undefined, result.tokenVersion);
    const response = NextResponse.json({
      success: true,
      message: 'Credenciales de acceso actualizadas con éxito.',
      username: result.updatedUsername,
    });

    const isHttps =
      req.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' ||
      req.nextUrl.protocol === 'https:';

    response.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: freshToken,
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });

    return response;
  } catch (error: any) {
    console.error('Error en /api/auth/change-credentials:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Error interno al actualizar credenciales.' },
      { status: 500 }
    );
  }
}
