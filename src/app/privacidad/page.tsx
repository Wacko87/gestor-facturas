import Link from 'next/link';

export default function PrivacidadPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-12 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Política de Privacidad y Cookies</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Esta aplicación funciona en modo autoalojado (self-hosted). Los documentos, facturas y registros contables se almacenan localmente en la base de datos SQLite y el volumen de almacenamiento de tu propia instancia.
        </p>
        <p className="text-sm text-slate-600 leading-relaxed">
          Solo se utilizan cookies técnicas estrictamente necesarias (<code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">gestor_session</code> y <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">gestor_portal_pin_*</code>) para mantener la sesión autenticada y el acceso seguro al portal de asesoría. No se emplean cookies publicitarias ni de seguimiento.
        </p>
        <div className="pt-2">
          <Link href="/login" className="text-sm font-semibold text-emerald-700 hover:underline">
            ← Volver al acceso
          </Link>
        </div>
      </div>
    </main>
  );
}
