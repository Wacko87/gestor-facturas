import { NextRequest, NextResponse } from 'next/server';
import { sendQuarterEmail } from '@/lib/email';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { saveSettings } from '@/lib/db';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const ano = Number(body.ano) || new Date().getFullYear();
    const trimestre = Number(body.trimestre) || 0;
    const customSubject = body.customSubject;
    const customBody = body.customBody;
    const markAsReported = body.markAsReported !== false;
    const to = body.to || body.email_asesoria;
    const sendCopy = body.sendCopy !== false;
    const invoiceIds = Array.isArray(body.invoiceIds) ? body.invoiceIds.map(Number).filter(Boolean) : undefined;

    // Persistir el email de la asesoría si se envía o actualiza en la petición
    if (to) {
      saveSettings({ email_asesoria: to });
    }

    // Persistir credenciales SMTP si se configuran o actualizan desde el modal
    if (body.smtp_host && body.smtp_user) {
      const port = body.smtp_port ? Number(body.smtp_port) : 587;
      const updateData: any = {
        smtp_host: body.smtp_host,
        smtp_port: port,
        smtp_user: body.smtp_user,
        smtp_secure: port === 465,
      };
      if (body.smtp_pass) {
        updateData.smtp_pass = body.smtp_pass;
      }
      saveSettings(updateData);
    }

    const result = await sendQuarterEmail(ano, trimestre, {
      customSubject,
      customBody,
      markAsReported,
      to,
      sendCopy,
      invoiceIds,
    });

    return NextResponse.json({
      message: `¡Correo enviado exitosamente a ${result.to}! Se han marcado ${result.reportedCount} facturas como informadas a la asesoría.`,
      ...result,
    });
  } catch (error: any) {
    console.error('Error enviando email a asesoría:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al enviar el correo.') }, { status: 500 });
  }
}
