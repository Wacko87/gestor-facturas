import { NextRequest, NextResponse } from 'next/server';
import { testSmtpConnection } from '@/lib/email';
import { saveSettings } from '@/lib/db';
import { requireAdminAuth, safeErrorMessage } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const adminCheck = await requireAdminAuth(req);
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const body = await req.json();
    // Temporarily save or update SMTP settings if passed in body
    if (body.smtp_host || body.smtp_user) {
      const port = Number(body.smtp_port) || 587;
      const rawPass = body.smtp_pass;
      const smtp_pass = (rawPass && !rawPass.includes('•••') && rawPass !== '••••••••') ? rawPass : undefined;
      saveSettings({
        smtp_host: body.smtp_host,
        smtp_port: port,
        smtp_user: body.smtp_user,
        ...(smtp_pass ? { smtp_pass } : {}),
        smtp_secure: port === 465,
      });
    }

    const test = await testSmtpConnection();
    return NextResponse.json(test);
  } catch (error: any) {
    return NextResponse.json({ success: false, message: safeErrorMessage(error, 'Error al probar conexión SMTP.') }, { status: 500 });
  }
}
