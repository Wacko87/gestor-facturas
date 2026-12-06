'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthOrPortal = pathname === '/login' || pathname?.startsWith('/portal');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50/80 text-slate-900">
      <Navbar />
      <div className={`flex-1 flex flex-col ${isAuthOrPortal ? '' : 'lg:pl-64'}`}>
        <main className={`flex-1 w-full mx-auto ${pathname === '/login' ? '' : 'max-w-7xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8'}`}>
          {children}
        </main>
        {pathname !== '/login' && (
          <footer className="border-t border-slate-200/80 bg-white/80 py-5 px-4 text-center text-xs text-slate-500">
            <p>
              Eco Nutrición &bull; Gestor de Facturas para Asesoría &bull; Control Trimestral &bull; Modelo 303 &bull; IA Gemini 3.8 Flash
            </p>
          </footer>
        )}
      </div>
    </div>
  );
}
