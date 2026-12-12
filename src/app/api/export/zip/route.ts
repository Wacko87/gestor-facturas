import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { buildQuarterZipPackage } from '@/lib/export-package';

/**
 * Thin HTTP adapter: parses the query params, delegates all ZIP assembly to
 * `buildQuarterZipPackage` and streams the resulting buffer to the client.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const idsParam = searchParams.get('ids');
    const ids = idsParam
      ? idsParam.split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => !isNaN(n))
      : undefined;

    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : 0;

    const { buffer, filename } = await buildQuarterZipPackage(ano, trimestre, ids, {
      summaryVariant: 'route',
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error: any) {
    console.error('Error generando ZIP:', error);
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error interno al generar el ZIP.') },
      { status: 500 }
    );
  }
}
