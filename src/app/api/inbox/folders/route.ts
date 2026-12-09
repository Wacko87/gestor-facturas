import { NextRequest, NextResponse } from 'next/server';
import { listImapFolders } from '@/lib/imap';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const result = await listImapFolders();
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, folders: ['INBOX'], message: safeErrorMessage(err, 'Error al listar carpetas IMAP.') }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const result = await listImapFolders(body);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, folders: ['INBOX'], message: safeErrorMessage(err, 'Error al listar carpetas IMAP.') }, { status: 500 });
  }
}
