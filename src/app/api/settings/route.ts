import { NextRequest, NextResponse } from 'next/server';
import { getSettings, saveSettings } from '@/lib/db';
import { verifyApiAuth } from '@/lib/auth';

const MASKED = '••••••••';

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyApiAuth(req);
    if (!auth.valid || !auth.user) {
      return NextResponse.json({ success: false, error: auth.error || 'No autorizado' }, { status: 401 });
    }

    const settings = getSettings();
    const hasGeminiKey = Boolean(settings.gemini_api_key && !settings.gemini_api_key.includes('•') && settings.gemini_api_key.trim().length > 5);
    const safeSettings = {
      ...settings,
      has_gemini_api_key: hasGeminiKey,
      gemini_api_key: hasGeminiKey ? MASKED : '',
      smtp_pass: settings.smtp_pass ? MASKED : '',
      imap_pass: settings.imap_pass ? MASKED : '',
      telegram_bot_token: settings.telegram_bot_token ? MASKED : '',
    };
    return NextResponse.json({ success: true, settings: safeSettings });
  } catch (error: any) {
    console.error('Error en GET /api/settings:', error);
    return NextResponse.json({ success: false, error: 'Error interno al cargar la configuración.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyApiAuth(req);
    if (!auth.valid || !auth.user) {
      return NextResponse.json({ success: false, error: auth.error || 'No autorizado' }, { status: 401 });
    }

    // Control RBAC: Solo el administrador principal puede modificar configuración sensible
    if (!auth.user.is_default && auth.user.username.toLowerCase() !== 'admin') {
      return NextResponse.json({ success: false, error: 'Solo el administrador principal puede modificar la configuración del sistema.' }, { status: 403 });
    }

    const body = await req.json();
    const updated = saveSettings(body);
    const hasGeminiKey = Boolean(updated.gemini_api_key && !updated.gemini_api_key.includes('•') && updated.gemini_api_key.trim().length > 5);
    const safeSettings = {
      ...updated,
      has_gemini_api_key: hasGeminiKey,
      gemini_api_key: hasGeminiKey ? MASKED : '',
      smtp_pass: updated.smtp_pass ? MASKED : '',
      imap_pass: updated.imap_pass ? MASKED : '',
      telegram_bot_token: updated.telegram_bot_token ? MASKED : '',
    };
    return NextResponse.json({ success: true, settings: safeSettings });
  } catch (error: any) {
    console.error('Error en POST /api/settings:', error);
    return NextResponse.json({ success: false, error: 'Error interno al guardar la configuración.' }, { status: 500 });
  }
}
