import { NextRequest, NextResponse } from 'next/server';
import { listImapFolders } from '@/lib/imap';

export async function GET() {
  try {
    const result = await listImapFolders();
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, folders: ['INBOX'], message: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const result = await listImapFolders(body);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, folders: ['INBOX'], message: err.message }, { status: 500 });
  }
}
