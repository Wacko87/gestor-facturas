import { NextRequest, NextResponse } from 'next/server';
import { getInvoiceById, updateInvoice, deleteInvoice, getSettings } from '@/lib/db';
import { auditInvoiceLegality } from '@/lib/fiscalAudit';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const invoice = getInvoiceById(Number(id));
    if (!invoice) {
      return NextResponse.json({ success: false, error: 'Factura no encontrada' }, { status: 404 });
    }
    const settings = getSettings();
    const audit = auditInvoiceLegality(invoice, settings.cif_titular);
    return NextResponse.json({ success: true, invoice, audit });
  } catch (error: any) {
    console.error('Error en GET /api/invoices/[id]:', error);
    return NextResponse.json({ success: false, error: 'Error interno al obtener la factura.' }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    const numFields = ['base_imponible', 'cuota_iva', 'cuota_irpf', 'total'] as const;
    for (const f of numFields) {
      if (body[f] !== undefined && body[f] !== null) {
        const val = Number(body[f]);
        if (!Number.isFinite(val) || Math.abs(val) > 10_000_000) {
          return NextResponse.json(
            { success: false, error: `Importe fuera de rango válido en ${f}.` },
            { status: 400 }
          );
        }
      }
    }
    for (const pctField of ['tipo_iva', 'tipo_irpf'] as const) {
      if (body[pctField] !== undefined && body[pctField] !== null) {
        const pct = Number(body[pctField]);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          return NextResponse.json(
            { success: false, error: `Porcentaje inválido en ${pctField} (debe estar entre 0 y 100).` },
            { status: 400 }
          );
        }
      }
    }

    const force = req.nextUrl.searchParams.get('force') === 'true';
    const updated = updateInvoice(Number(id), body, force);
    if (!updated) {
      return NextResponse.json({ success: false, error: 'No se pudo actualizar la factura' }, { status: 404 });
    }
    return NextResponse.json({ success: true, invoice: updated });
  } catch (error: any) {
    console.error('Error en PUT /api/invoices/[id]:', error);
    const isBusinessRule = typeof error?.message === 'string' && error.message.includes('VeriFactu');
    return NextResponse.json(
      { success: false, error: isBusinessRule ? error.message : 'Error interno al actualizar la factura.' },
      { status: isBusinessRule ? 409 : 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const force = req.nextUrl.searchParams.get('force') === 'true';
    const success = deleteInvoice(Number(id), force);
    if (!success) {
      return NextResponse.json({ success: false, error: 'No se pudo eliminar la factura' }, { status: 404 });
    }
    return NextResponse.json({ success: true, message: 'Factura eliminada correctamente' });
  } catch (error: any) {
    console.error('Error en DELETE /api/invoices/[id]:', error);
    const isBusinessRule = typeof error?.message === 'string' && error.message.includes('VeriFactu');
    return NextResponse.json(
      { success: false, error: isBusinessRule ? error.message : 'Error interno al eliminar la factura.' },
      { status: isBusinessRule ? 409 : 500 }
    );
  }
}
