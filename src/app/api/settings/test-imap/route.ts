import { NextRequest, NextResponse } from 'next/server';
import { testImapConnection } from '@/lib/imap';
import { requireAdminAuth } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const adminCheck = await requireAdminAuth(req);
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const body = await req.json();
    const result = await testImapConnection(body);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
