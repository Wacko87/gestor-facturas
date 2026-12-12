import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import { verifyApiAuth, verifyPortalAccess } from '@/lib/auth';
import { resolveInvoiceFilePath } from '@/lib/storage';
import { getInvoicePeriodByFilename } from '@/lib/db';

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
      const pinCookie = req.cookies.get(`gestor_portal_pin_${portalTokenStr}`)?.value;
      const providedPin = req.headers.get('x-portal-pin') || pinCookie;
      const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown-portal-client';

      const access = verifyPortalAccess({ token: portalTokenStr, providedPin, clientIp });
      if (!access.ok) {
        const status = access.status === 404 ? 403 : access.status;
        return new NextResponse(`Acceso denegado: ${access.error}`, { status });
      }
      validatedPortalToken = access.portalToken;
    }
    const { filepath } = await params;
    if (!filepath || filepath.length === 0) {
      return new NextResponse('Ruta no especificada', { status: 400 });
    }

    // Join path segments
    const joinedPath = filepath.join('/');

    // Single path authority: normalizes, strips prefixes, enforces the sandbox.
    const fullPath = resolveInvoiceFilePath(joinedPath);
    const normalized = path.normalize(joinedPath);
    const filenameOnly = path.basename(normalized);

    if (!fullPath) {
      const attemptedTraversal = normalized.split(/[\\/]+/).includes('..');
      return attemptedTraversal
        ? new NextResponse('Acceso denegado: fuera del almacén permitido', { status: 403 })
        : new NextResponse('Archivo no encontrado', { status: 404 });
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
