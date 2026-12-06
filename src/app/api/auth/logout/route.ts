import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME } from '@/lib/auth-token';

export async function POST(req: NextRequest) {
  const isHttps =
    req.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' ||
    req.nextUrl.protocol === 'https:';

  const response = NextResponse.json({ success: true, message: 'Sesión cerrada con éxito.' });
  response.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
