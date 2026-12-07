import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import { verifyApiAuth } from '@/lib/auth';
import { getPortalToken, getInvoicePeriodByFilename } from '@/lib/db';
import { checkLoginRateLimit, recordFailedLogin, resetLoginRateLimit } from '@/lib/rate-limit';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filepath: string[] }> }
) {
  try {
    // 0. Defense-in-depth Authentication Check:
    // Requires either a valid stateful session OR a valid active portal token
    const authCheck = await verifyApiAuth(req);

    let validatedPortalToken: any = null;
    if (!authCheck.valid) {
      const portalTokenStr = req.nextUrl.searchParams.get('portal_token');
      if (!portalTokenStr) {
        return new NextResponse('Acceso denegado: Se requiere autenticación.', { status: 401 });
      }
      const portalToken = getPortalToken(portalTokenStr);
      if (!portalToken || !portalToken.activo) {
        return new NextResponse('Acceso denegado: Enlace de acceso no válido o revocado.', { status: 403 });
      }
      if (portalToken.fecha_expiracion) {
        const expDate = new Date(portalToken.fecha_expiracion);
        if (new Date() > expDate) {
          return new NextResponse('Acceso denegado: Este enlace de acceso ha caducado.', { status: 410 });
        }
      }

      // Validar PIN si el enlace de portal lo requiere (con rate limit anti-fuerza bruta)
      if (portalToken.pin_code && portalToken.pin_code.trim().length > 0) {
        const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown-portal-client';
        const rateLimitKey = `portal_pin_${portalTokenStr}_${clientIp}`;
        const rateLimit = checkLoginRateLimit(rateLimitKey, 5, 15 * 60 * 1000);
        if (!rateLimit.allowed) {
          return new NextResponse(`Demasiados intentos incorrectos de PIN. Espera ${rateLimit.retryAfterSeconds}s.`, { status: 429 });
        }

        const expectedPin = portalToken.pin_code.trim();
        const pinCookie = req.cookies.get(`gestor_portal_pin_${portalTokenStr}`)?.value;
        const providedPin = (req.headers.get('x-portal-pin') || pinCookie || '').trim();
        let pinMatches = false;
        if (expectedPin.length > 0 && providedPin.length === expectedPin.length) {
          let diff = 0;
          for (let i = 0; i < expectedPin.length; i++) {
            diff |= expectedPin.charCodeAt(i) ^ providedPin.charCodeAt(i);
          }
          pinMatches = (diff === 0);
        }
        if (!pinMatches) {
          if (providedPin) {
            recordFailedLogin(rateLimitKey, 5, 15 * 60 * 1000);
          }
          return new NextResponse('Acceso denegado: Se requiere código PIN de acceso válido.', { status: 403 });
        }
        resetLoginRateLimit(rateLimitKey);
      }
      validatedPortalToken = portalToken;
    }
    const { filepath } = await params;
    if (!filepath || filepath.length === 0) {
      return new NextResponse('Ruta no especificada', { status: 400 });
    }

    // Join path segments
    const joinedPath = filepath.join('/');

    // Prevent directory traversal attacks
    const normalized = path.normalize(joinedPath).replace(/^(\.\.[\/\\])+/, '');
    
    // Strip leading prefixes if present
    const cleanSubPath = normalized.replace(/^(\/?(app\/)?(storage|uploads)\/)/, '');
    const filenameOnly = path.basename(normalized);

    const storageDir = path.resolve(process.cwd(), 'storage');
    const uploadsDir = path.resolve(process.cwd(), 'uploads');

    // ONLY search inside storage and uploads directories
    const candidates = [
      path.join(storageDir, cleanSubPath),
      path.join(uploadsDir, cleanSubPath),
      path.join(storageDir, filenameOnly),
      path.join(uploadsDir, filenameOnly),
    ];

    let fullPath = candidates.find((p) => {
      try {
        return fs.existsSync(p) && !fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    });

    if (!fullPath) {
      return new NextResponse('Archivo no encontrado', { status: 404 });
    }

    const resolved = path.resolve(fullPath);
    // Strict directory sandbox enforcement (with trailing separator to block sibling prefix matches)
    if (!resolved.startsWith(storageDir + path.sep) && !resolved.startsWith(uploadsDir + path.sep)) {
      return new NextResponse('Acceso denegado: fuera del almacén permitido', { status: 403 });
    }

    // Si el acceso es mediante portal_token, exigir que el archivo pertenezca a una factura del año y trimestre autorizados
    if (validatedPortalToken) {
      const invoicePeriod = getInvoicePeriodByFilename(filenameOnly);
      if (!invoicePeriod) {
        return new NextResponse('Acceso denegado: El archivo no está vinculado a ninguna factura autorizada.', { status: 403 });
      }
      const matchesYear = invoicePeriod.ano === validatedPortalToken.ano;
      const matchesQuarter = validatedPortalToken.trimestre === 0 || invoicePeriod.trimestre === validatedPortalToken.trimestre;
      if (!matchesYear || !matchesQuarter) {
        return new NextResponse('Acceso denegado: El archivo solicitado no pertenece al periodo autorizado para este enlace.', { status: 403 });
      }
    }

    const ext = path.extname(fullPath).toLowerCase();
    const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.xlsx', '.zip'];
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return new NextResponse('Tipo de archivo no permitido', { status: 403 });
    }

    const fileBuffer = fs.readFileSync(fullPath);

    let contentType = 'application/octet-stream';
    if (ext === '.pdf') contentType = 'application/pdf';
    else if (ext === '.png') contentType = 'image/png';
    else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
    else if (ext === '.webp') contentType = 'image/webp';

    const safeFilename = path.basename(fullPath);

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `inline; filename="${safeFilename}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: any) {
    console.error('Error en GET /api/files:', error);
    return new NextResponse('Error interno al servir el archivo.', { status: 500 });
  }
}
