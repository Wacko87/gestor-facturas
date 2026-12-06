import { NextRequest, NextResponse } from 'next/server';
import { syncInvoicesFromImap } from '@/lib/imap';
import { saveSettings } from '@/lib/db';

export async function POST(req: NextRequest) {
  try {
    let customConfig: any = {};
    try {
      customConfig = await req.json();
    } catch {}

    // Si se solicita guardar la etiqueta/carpeta seleccionada como predeterminada
    if (customConfig?.folder && customConfig?.saveAsDefault !== false) {
      saveSettings({ imap_folder: customConfig.folder });
    }

    const result = await syncInvoicesFromImap(customConfig);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Error during IMAP sync:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
