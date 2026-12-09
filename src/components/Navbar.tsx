'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { 
  FileText, 
  LayoutDashboard, 
  UploadCloud, 
  Archive, 
  Settings, 
  PlusCircle,
  Calendar,
  BarChart3,
  LogOut,
  User,
  ShieldCheck
} from 'lucide-react';

export default function Navbar() {
  const pathname = usePathname();
  const [username, setUsername] = useState<string>('admin');

  useEffect(() => {
    if (pathname !== '/login' && !pathname?.startsWith('/portal')) {
      fetch('/api/auth/me')
        .then((r) => r.json())
        .then((d) => {
          if (d.authenticated && d.user?.username) {
            setUsername(d.user.username);
          }
        })
        .catch(() => {});
    }
  }, [pathname]);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.href = '/login';
    }
  };

  // Do not render navbar on login page
  if (pathname === '/login') {
    return null;
  }

  // Specialized Dark Executive header for Asesoría portal
  if (pathname?.startsWith('/portal')) {
    return (
      <header className="sticky top-0 z-40 bg-slate-900 text-white border-b border-slate-800 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-white rounded-xl px-3 py-1.5 shadow-sm flex items-center justify-center">
              <img
                src="/logo.webp"
                alt="Eco Nutrición"
                className="h-11 w-auto object-contain"
              />
            </div>
            <div className="h-8 w-px bg-slate-700 hidden sm:block" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-white text-sm sm:text-base">Portal Fiscal para Asesoría</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                Acceso Autorizado
              </span>
            </div>
          </div>
          <div className="text-xs text-slate-400 font-medium hidden md:block">
            Libro Registro &amp; Paquete de Justificantes AEAT
          </div>
        </div>
      </header>
    );
  }

  const navItems = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard },
    { name: 'Facturas', href: '/invoices', icon: FileText },
    { name: 'Calendarios', href: '/calendar', icon: Calendar },
    { name: 'Analítica / BI', href: '/analytics', icon: BarChart3 },
    { name: 'Subir / OCR', href: '/upload', icon: UploadCloud },
    { name: 'Asesoría', href: '/export', icon: Archive },
    { name: 'Ajustes', href: '/settings', icon: Settings },
  ];

  return (
    <>
      {/* Desktop Dark Executive Sidebar (Diseño 2) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-900 text-slate-300 border-r border-slate-800 z-40 shadow-xl">
        {/* Prominent White Rounded Brand Card */}
        <div className="px-4 pt-5 pb-3">
          <Link
            href="/"
            className="group block bg-white rounded-2xl p-4 shadow-lg shadow-black/25 border border-white/10 hover:scale-[1.01] transition-transform duration-200"
          >
            <div className="flex flex-col items-center text-center">
              <img
                src="/logo.webp"
                alt="Eco Nutrición"
                className="w-44 h-auto object-contain"
              />
              <span className="mt-2.5 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                Gestor Fiscal · Pro
              </span>
            </div>
          </Link>
        </div>

        {/* Primary CTA */}
        <div className="px-4 pt-2 pb-2">
          <Link
            href="/upload"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-slate-950 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] shadow-md shadow-emerald-500/20 transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            Nueva Factura / OCR
          </Link>
        </div>

        {/* Vertical Navigation */}
        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-400 font-semibold border border-emerald-500/30 shadow-xs'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>

        {/* Dark User & Logout Footer */}
        <div className="p-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{username}</p>
              <p className="text-[10px] text-slate-400 font-medium">Sesión activa</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-slate-800 hover:border-rose-500/30 transition-all cursor-pointer shrink-0"
            title="Cerrar sesión de usuario"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Salir</span>
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Dark Top Header + Bottom Bar */}
      <header className="lg:hidden sticky top-0 z-40 bg-slate-900 text-white border-b border-slate-800 shadow-md">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="bg-white rounded-xl px-2.5 py-1 shadow-sm flex items-center justify-center">
              <img
                src="/logo.webp"
                alt="Eco Nutrición"
                className="h-9 w-auto object-contain"
              />
            </div>
            <span className="hidden sm:inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              Gestor Fiscal
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/upload"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-950 bg-emerald-500 hover:bg-emerald-400 shadow-sm transition-all"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Subir</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-slate-800 transition-all cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Mobile Quick Nav Bar */}
        <div className="border-t border-slate-800 bg-slate-950/80 px-2 py-1.5 flex justify-around items-center overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center py-1 px-2 text-xs font-medium shrink-0 ${
                  isActive ? 'text-emerald-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span className="text-[10px]">{item.name.split(' ')[0]}</span>
              </Link>
            );
          })}
        </div>
      </header>
    </>
  );
}
