import { NextRequest, NextResponse } from 'next/server';
import { getAllUsers, createUser, deleteUser, verifyApiAuth, safeErrorMessage } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const session = await verifyApiAuth(req);
    if (!session.valid) {
      return NextResponse.json({ success: false, error: session.error || 'No autorizado' }, { status: 401 });
    }

    const users = getAllUsers();
    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    console.error('Error en GET /api/auth/users:', error);
    return NextResponse.json({ success: false, error: 'Error al listar usuarios.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await verifyApiAuth(req);
    if (!session.valid || !session.user) {
      return NextResponse.json({ success: false, error: session.error || 'No autorizado' }, { status: 401 });
    }

    // Control RBAC: Solo el administrador principal puede dar de alta nuevos usuarios
    if (!session.user.is_default && session.user.username.toLowerCase() !== 'admin') {
      return NextResponse.json({ success: false, error: 'Solo el administrador principal puede crear nuevos usuarios.' }, { status: 403 });
    }

    const body = await req.json();
    const { username, password } = body;

    const res = createUser(username, password);
    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: `Usuario '${res.user?.username}' creado con éxito.`,
      user: res.user,
    });
  } catch (error: any) {
    console.error('Error en POST /api/auth/users:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error al crear usuario.') }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await verifyApiAuth(req);
    if (!session.valid || !session.user) {
      return NextResponse.json({ success: false, error: session.error || 'No autorizado' }, { status: 401 });
    }

    // Control RBAC: Solo el administrador principal puede eliminar usuarios
    if (!session.user.is_default && session.user.username.toLowerCase() !== 'admin') {
      return NextResponse.json({ success: false, error: 'Solo el administrador principal puede eliminar usuarios.' }, { status: 403 });
    }

    const body = await req.json();
    const { username } = body;

    if (!username) {
      return NextResponse.json({ success: false, error: 'Debes indicar el nombre de usuario a eliminar.' }, { status: 400 });
    }

    const res = deleteUser(username, session.user.username);
    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: `Usuario '${username}' eliminado con éxito.`,
    });
  } catch (error: any) {
    console.error('Error en DELETE /api/auth/users:', error);
    return NextResponse.json({ success: false, error: safeErrorMessage(error, 'Error al eliminar usuario.') }, { status: 500 });
  }
}
