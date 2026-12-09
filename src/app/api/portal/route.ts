import { NextRequest, NextResponse } from 'next/server';
import { 
  createPortalToken, 
  getAllPortalTokens, 
  revokePortalToken, 
  deletePortalToken 
} from '@/lib/db';
import { requireAdminAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const adminCheck = await requireAdminAuth(req);
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const tokens = getAllPortalTokens();
    return NextResponse.json({ success: true, tokens });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al obtener enlaces de gestoría') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminCheck = await requireAdminAuth(req);
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const body = await req.json();
    const { ano, trimestre, nombre_gestor, pin_code, dias_validez } = body;

    if (!ano) {
      return NextResponse.json(
        { success: false, error: 'El ejercicio fiscal (año) es obligatorio' },
        { status: 400 }
      );
    }

    const token = createPortalToken({
      ano: Number(ano),
      trimestre: Number(trimestre ?? 0),
      nombre_gestor: nombre_gestor || 'Asesoría Fiscal',
      pin_code: pin_code ? String(pin_code).trim() : undefined,
      dias_validez: dias_validez ? Number(dias_validez) : undefined,
    });

    return NextResponse.json({ success: true, token });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al crear enlace mágico') },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const adminCheck = await requireAdminAuth(req);
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token');
    const id = searchParams.get('id');

    if (id) {
      deletePortalToken(Number(id));
      return NextResponse.json({ success: true, message: 'Enlace eliminado' });
    }

    if (token) {
      revokePortalToken(token);
      return NextResponse.json({ success: true, message: 'Enlace revocado' });
    }

    return NextResponse.json(
      { success: false, error: 'Parámetros insuficientes (token o id)' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(error, 'Error al revocar enlace') },
      { status: 500 }
    );
  }
}
