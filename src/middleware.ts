import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifySessionToken, AUTH_COOKIE_NAME } from '@/lib/auth-token';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 0. Block scanner/bot POST/PUT/DELETE attempts to page routes (e.g. POST /login or POST /)
  // All app mutations strictly use /api/* endpoints. Non-GET requests to page routes
  // trigger Next.js Server Action resolution which logs "Server Reference ID did not match".
  if (!pathname.startsWith('/api/') && request.method !== 'GET' && request.method !== 'HEAD') {
    return new NextResponse('Method Not Allowed', { status: 405 });
  }

  // 1. Allow public static assets (excluding /api/) and auth API endpoints
  const isStaticAsset =
    !pathname.startsWith('/api/') &&
    pathname.match(/\.(png|jpg|jpeg|svg|webp|ico|css|js|woff|woff2|ttf)$/);

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/login' ||
    pathname === '/privacidad' ||
    pathname === '/terminos' ||
    pathname === '/robots.txt' ||
    pathname === '/favicon.ico' ||
    isStaticAsset
  ) {
    // If user is already authenticated and visits /login, redirect to dashboard /
    if (pathname === '/login') {
      const sessionCookie = request.cookies.get(AUTH_COOKIE_NAME)?.value;
      if (sessionCookie) {
        const check = await verifySessionToken(sessionCookie);
        if (check.valid) {
          return NextResponse.redirect(new URL('/', request.url));
        }
      }
    }
    return NextResponse.next();
  }

  // 2. Allow public portal magic links for asesores (protected by their own PIN system)
  // NOTE: Strictly protect /api/portal management route (GET, POST, DELETE) which requires full admin session!
  const isPublicPortalTokenApi = /^\/api\/portal\/[a-zA-Z0-9_-]+$/.test(pathname);
  if (pathname.startsWith('/portal') || isPublicPortalTokenApi) {
    return NextResponse.next();
  }

  // 3. Allow Telegram Bot webhook
  if (pathname.startsWith('/api/telegram/webhook')) {
    return NextResponse.next();
  }

  // 4. Allow file access when a portal_token query param is supplied (validated in route handler)
  if (pathname.startsWith('/api/files/') && request.nextUrl.searchParams.has('portal_token')) {
    return NextResponse.next();
  }

  // 5. Verify session cookie for all protected routes (dashboard, invoices, settings, upload, calendar, api)
  const sessionCookie = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const check = sessionCookie ? await verifySessionToken(sessionCookie) : { valid: false };

  if (!check.valid) {
    // For API routes, return 401 Unauthorized JSON
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { success: false, error: 'Sesión no iniciada o caducada. Por favor, inicia sesión.' },
        { status: 401 }
      );
    }

    // For page routes, redirect to /login
    const loginUrl = new URL('/login', request.url);
    if (pathname !== '/') {
      loginUrl.searchParams.set('from', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
