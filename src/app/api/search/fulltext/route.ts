import { NextRequest, NextResponse } from 'next/server';
import { searchFullTextInInvoices } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q') || '';

    if (!query.trim()) {
      return NextResponse.json({
        success: true,
        query: '',
        total: 0,
        results: [],
      });
    }

    const results = searchFullTextInInvoices(query.trim());

    return NextResponse.json({
      success: true,
      query: query.trim(),
      total: results.length,
      results,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error en búsqueda full-text') },
      { status: 500 }
    );
  }
}
