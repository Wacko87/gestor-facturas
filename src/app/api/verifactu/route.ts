import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth, safeErrorMessage } from '@/lib/auth';
import { verifyLedgerIntegrity, sealInvoiceWithVeriFactu, getLastVeriFactuHash } from '@/lib/verifactu';
import { getInvoiceById } from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const audit = verifyLedgerIntegrity();
    const lastHash = getLastVeriFactuHash();

    return NextResponse.json({
      success: true,
      verifactu: {
        isIntegrityValid: audit.isValid,
        totalInvoicesVerified: audit.totalVerified,
        lastChainedHash: lastHash,
        discrepancy: audit.reason || null,
        brokenInvoiceId: audit.brokenInvoiceId || null,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: safeErrorMessage(err, 'Error interno en VeriFactu.') }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiAuth(req);
    if ('response' in auth) return auth.response;
    const body = await req.json();
    const { action, invoiceId } = body;

    if (action === 'seal') {
      if (!invoiceId) {
        return NextResponse.json({ success: false, error: 'invoiceId requerido' }, { status: 400 });
      }

      const inv = getInvoiceById(Number(invoiceId));
      if (!inv) {
        return NextResponse.json({ success: false, error: 'Factura no encontrada' }, { status: 404 });
      }

      if (inv.tipo !== 'emitida') {
        return NextResponse.json({ success: false, error: 'Solo las facturas emitidas requieren sellado VeriFactu' }, { status: 400 });
      }

      const sealed = sealInvoiceWithVeriFactu(Number(invoiceId));
      return NextResponse.json({
        success: true,
        message: 'Factura sellada criptográficamente con éxito',
        invoice: sealed,
      });
    }

    if (action === 'audit') {
      const audit = verifyLedgerIntegrity();
      return NextResponse.json({ success: true, audit });
    }

    return NextResponse.json({ success: false, error: 'Acción no soportada' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: safeErrorMessage(err, 'Error interno en VeriFactu.') }, { status: 500 });
  }
}
