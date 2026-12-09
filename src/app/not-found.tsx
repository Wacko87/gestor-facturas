import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white text-slate-900 rounded-3xl p-8 text-center shadow-2xl border border-slate-200">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700 bg-emerald-50 border border-emerald-200 inline-block px-3 py-1 rounded-full mb-4">
          Error 404
        </p>
        <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Página no encontrada</h1>
        <p className="text-sm text-slate-600 mb-6">
          La ruta solicitada no existe o ya no está disponible.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-colors"
        >
          Volver al panel principal
        </Link>
      </div>
    </main>
  );
}
