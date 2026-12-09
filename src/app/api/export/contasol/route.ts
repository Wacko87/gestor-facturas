import { NextRequest, NextResponse } from 'next/server';
import { getAllInvoices } from '@/lib/db';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { generateContaSolIVR, generateContaSolIVS, generateContaSolWorkbook } from '@/lib/excel';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : new Date().getFullYear();
    const trimestre = searchParams.get('trimestre') ? Number(searchParams.get('trimestre')) : 0;
    const tipo = (searchParams.get('tipo') || 'completo').toLowerCase();

    const emitidas = getAllInvoices({ tipo: 'emitida', ano, trimestre });
    const recibidas = getAllInvoices({ tipo: 'recibida', ano, trimestre });

    let buffer: Buffer;
    let filename: string;

    const periodoSuffix = trimestre === 0 ? `Anual_${ano}` : `${ano}_T${trimestre}`;

    if (tipo === 'ivr') {
      buffer = generateContaSolIVR(emitidas);
      filename = `IVR.xlsx`;
    } else if (tipo === 'ivs') {
      buffer = generateContaSolIVS(recibidas);
      filename = `IVS.xlsx`;
    } else {
      buffer = generateContaSolWorkbook(emitidas, recibidas);
      filename = `ContaSOL_Libros_IVA_${periodoSuffix}.xlsx`;
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error: any) {
    console.error('Error generando archivo ContaSOL:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error interno al generar ContaSOL.') }, { status: 500 });
  }
}
