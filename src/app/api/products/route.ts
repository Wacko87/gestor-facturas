import { NextRequest, NextResponse } from 'next/server';
import { searchProducts } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q') || '';

    if (!query.trim()) {
      return NextResponse.json({ success: true, items: [] });
    }

    const items = searchProducts(query);
    return NextResponse.json({ success: true, items });
  } catch (error: any) {
    console.error('Error searching products:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
