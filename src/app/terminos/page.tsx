import Link from 'next/link';

export default function TerminosPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-12 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Términos de Uso</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          El acceso a esta plataforma está restringido a usuarios autorizados y asesores fiscales con enlace temporal válido. La verificación final de los datos extraídos por OCR y de los registros fiscales corresponde siempre al titular o su asesoría.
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
