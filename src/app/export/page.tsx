'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { 
  Archive, 
  FileSpreadsheet, 
  Mail, 
  Download, 
  Copy, 
  Check, 
  ExternalLink, 
  Calendar, 
  TrendingUp, 
  TrendingDown, 
  CheckCircle2,
  AlertCircle,
  Clock,
  Send,
  CheckCheck,
  Receipt,
  Settings as SettingsIcon,
  Link2,
  KeyRound,
  ShieldCheck,
  Lock,
  Unlock,
  Trash2,
  Eye,
  X,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Info,
  Sparkles
} from 'lucide-react';
import { QuarterStats, BusinessSettings, PortalToken } from '@/lib/types';
import DirectEmailModal from '@/components/DirectEmailModal';

export default function ExportPage() {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<number>(1);
  const [stats, setStats] = useState<QuarterStats | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Email sending state
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState<{ success: boolean; message: string } | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);

  // Direct Email Modal State
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);

  // Magic Link Portal State (Opción 7)
  const [tokens, setTokens] = useState<PortalToken[]>([]);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [creatingToken, setCreatingToken] = useState(false);
  const [portalName, setPortalName] = useState('');
  const [portalPin, setPortalPin] = useState('');
  const [portalDays, setPortalDays] = useState<number>(30);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const fetchTokens = async () => {
    setLoadingTokens(true);
    try {
      const res = await fetch('/api/portal');
      const data = await res.json();
      if (data.success) {
        setTokens(data.tokens || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingTokens(false);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingToken(true);
    try {
      const res = await fetch('/api/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ano: selectedYear,
          trimestre: selectedQuarter,
          nombre_gestor: portalName.trim() || settings?.nombre_asesor || 'Asesoría Fiscal',
          pin_code: portalPin.trim() || undefined,
          dias_validez: portalDays > 0 ? portalDays : undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPortalPin('');
        fetchTokens();
      } else {
        alert(data.error || 'Error al generar enlace');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setCreatingToken(false);
    }
  };

  const handleRevokeToken = async (tok: string) => {
    if (!confirm('¿Deseas revocar inmediatamente este enlace? La gestoría ya no podrá acceder.')) return;
    try {
      const res = await fetch(`/api/portal?token=${tok}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) fetchTokens();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteToken = async (id: number) => {
    if (!confirm('¿Eliminar permanentemente este registro de enlace?')) return;
    try {
      const res = await fetch(`/api/portal?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) fetchTokens();
    } catch (err) {
      console.error(err);
    }
  };

  const copyPortalUrl = (tokenStr: string) => {
    const fullUrl = `${window.location.origin}/portal/${tokenStr}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedToken(tokenStr);
    setTimeout(() => setCopiedToken(null), 2500);
  };

  // Set default current quarter on mount
  useEffect(() => {
    const month = new Date().getMonth() + 1;
    let q = 1;
    if (month >= 1 && month <= 3) q = 1;
    else if (month >= 4 && month <= 6) q = 2;
    else if (month >= 7 && month <= 9) q = 3;
    else q = 4;
    setSelectedQuarter(q);

    // Fetch settings and magic link tokens
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.success) setSettings(data.settings);
      })
      .catch((err) => console.error(err));

    fetchTokens();
  }, []);

  const fetchStats = () => {
    setLoading(true);
    fetch(`/api/invoices?ano=${selectedYear}&trimestre=${selectedQuarter}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) setStats(data.stats);
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchStats();
  }, [selectedYear, selectedQuarter]);

  const handleSendDirectEmail = async () => {
    if (!settings?.email_asesoria) {
      alert('Configura primero el email de tu asesoría en Configuración.');
      return;
    }
    if (!confirm(`¿Confirmas el envío del paquete ZIP de ${selectedQuarter > 0 ? `T${selectedQuarter}` : 'todo el año'} ${selectedYear} a ${settings.email_asesoria}? Se marcarán las facturas como informadas.`)) {
      return;
    }

    setSendingEmail(true);
    setEmailResult(null);
    try {
      const res = await fetch('/api/export/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ano: selectedYear,
          trimestre: selectedQuarter,
          markAsReported: true,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Error al enviar email');
      setEmailResult({ success: true, message: data.message });
      fetchStats();
    } catch (err: any) {
      setEmailResult({ success: false, message: err.message });
    } finally {
      setSendingEmail(false);
    }
  };

  const handleBatchMark = async (informada: boolean) => {
    setBatchUpdating(true);
    try {
      const res = await fetch('/api/invoices/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ano: selectedYear,
          trimestre: selectedQuarter,
          informada,
        }),
      });
      const data = await res.json();
      if (data.success) {
        fetchStats();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setBatchUpdating(false);
    }
  };

  const emailSubject = `Facturas y Cierre Fiscal ${selectedQuarter > 0 ? `${selectedYear} T${selectedQuarter}` : selectedYear} - ${settings?.nombre_titular || 'Autónomo'}`;
  
  const emailBody = `Hola ${settings?.nombre_asesor || 'Asesoría'},

Te adjunto las facturas y justificantes correspondientes al ${selectedQuarter > 0 ? `Trimestre ${selectedQuarter} (T${selectedQuarter}) de ${selectedYear}` : `Ejercicio Completo ${selectedYear}`} para la preparación de los modelos trimestrales (Modelo 303, 130, etc.).

RESUMEN CONTABLE DEL PERIODO:
---------------------------------------------
1. INGRESOS (Facturas Emitidas):
   - Nº de Facturas: ${stats?.num_emitidas || 0}
   - Base Imponible: ${stats?.total_ingresos_base.toFixed(2) || '0.00'} €
   - IVA Repercutido Cobrado: ${stats?.total_ingresos_iva.toFixed(2) || '0.00'} €
   - Total Facturado: ${stats?.total_ingresos_total.toFixed(2) || '0.00'} €

2. GASTOS (Facturas Recibidas):
   - Nº de Facturas/Tickets: ${stats?.num_recibidas || 0}
   - Base Imponible Deducible: ${stats?.total_gastos_base.toFixed(2) || '0.00'} €
   - IVA Soportado: ${stats?.total_gastos_iva.toFixed(2) || '0.00'} €
   - Total Gastos: ${stats?.total_gastos_total.toFixed(2) || '0.00'} €

3. ESTIMACIÓN DE IMPUESTOS:
   - Rendimiento Neto: ${stats?.resultado_neto.toFixed(2) || '0.00'} €
   - Estimación Modelo 303 (IVA): ${stats?.balance_iva.toFixed(2) || '0.00'} € (${(stats?.balance_iva || 0) > 0 ? 'A ingresar' : 'A compensar'})
   - Retenciones IRPF: ${stats?.total_gastos_irpf.toFixed(2) || '0.00'} €
---------------------------------------------

Adjunto encontrarás el archivo ZIP con:
- El libro registro de facturas en Excel (.xlsx) con los desgloses de emitidas y recibidas.
- Carpeta 'ContaSOL/': Ficheros nativos 'IVR.xlsx' (Ventas) e 'IVS.xlsx' (Gastos) listos para importar directamente en ContaSOL (Software DELSOL).
- Todos los justificantes en PDF ordenados y renombrados con nomenclatura oficial (Fecha_CIF_NumFactura_Nombre).

Quedo a tu disposición si necesitas cualquier aclaración o documento adicional.

Un cordial saludo,
${settings?.nombre_titular || 'El Titular'}
${settings?.cif_titular ? `CIF/NIF: ${settings.cif_titular}` : ''}`;

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(emailBody);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const openEmailModal = () => {
    setIsEmailModalOpen(true);
  };

  const mailtoUrl = `mailto:${encodeURIComponent(settings?.email_asesoria || '')}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
            <Archive className="w-7 h-7 text-sky-600" />
            <span>Cierre de Trimestre y Envío a Asesoría</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Empaqueta todas las facturas en ZIP, genera el Libro de Registro en Excel y prepara el correo para tu gestor.
          </p>
        </div>

        {/* Period Selector */}
        <div className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(Number(e.target.value))}
            className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-slate-50 text-slate-800 focus:outline-none"
          >
            <option value={1}>1T (Ene - Mar)</option>
            <option value={2}>2T (Abr - Jun)</option>
            <option value={3}>3T (Jul - Sep)</option>
            <option value={4}>4T (Oct - Dic)</option>
            <option value={0}>Todo el Año</option>
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-slate-50 text-slate-800 focus:outline-none"
          >
            {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Quarter Metrics Summary */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
        <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">
          Resumen Fiscal del Periodo ({selectedQuarter > 0 ? `T${selectedQuarter}` : 'Anual'} {selectedYear})
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-100">
            <span className="text-xs font-medium text-emerald-800">Facturas Emitidas</span>
            <div className="text-xl font-black text-emerald-950 mt-1">
              {stats?.total_ingresos_base.toFixed(2)} €
            </div>
            <span className="text-[11px] text-emerald-700">
              {stats?.num_emitidas || 0} facturas (IVA: {stats?.total_ingresos_iva.toFixed(2)} €)
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-100">
            <span className="text-xs font-medium text-rose-800">Facturas Recibidas</span>
            <div className="text-xl font-black text-rose-950 mt-1">
              {stats?.total_gastos_base.toFixed(2)} €
            </div>
            <span className="text-[11px] text-rose-700">
              {stats?.num_recibidas || 0} facturas (IVA: {stats?.total_gastos_iva.toFixed(2)} €)
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-100">
            <span className="text-xs font-medium text-sky-800">Rendimiento Neto</span>
            <div className="text-xl font-black text-sky-950 mt-1">
              {stats?.resultado_neto.toFixed(2)} €
            </div>
            <span className="text-[11px] text-sky-700">
              Base Ingresos - Base Gastos
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-100">
            <span className="text-xs font-medium text-amber-800">Liquidación Modelo 303</span>
            <div className="text-xl font-black text-amber-950 mt-1">
              {stats ? Math.abs(stats.balance_iva).toFixed(2) : '0.00'} €
            </div>
            <span className="text-[11px] font-bold text-amber-800">
              {(stats?.balance_iva || 0) > 0 ? 'A pagar a Hacienda' : 'A compensar'}
            </span>
          </div>
        </div>

        {/* Tracking Bar: Informadas vs Pendientes */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 p-3.5 rounded-2xl">
          <div className="flex items-center gap-4 text-xs">
            <span className="font-bold text-slate-700">Estado de Envío a Asesoría:</span>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{stats?.num_informadas || 0} Informadas</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                <Clock className="w-3.5 h-3.5" />
                <span>{stats?.num_pendientes || 0} Pendientes</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleBatchMark(true)}
              disabled={batchUpdating}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              Marcar todas como Informadas
            </button>
            <button
              type="button"
              onClick={() => handleBatchMark(false)}
              disabled={batchUpdating}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              Desmarcar (poner pendientes)
            </button>
          </div>
        </div>
      </div>

      {/* Main Download Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Card 1: Paquete Completo ZIP y Envío Directo */}
        <div className="bg-gradient-to-br from-sky-900 to-indigo-950 text-white rounded-3xl p-6 sm:p-7 shadow-xl flex flex-col justify-between border border-sky-700/40">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                <Send className="w-6 h-6" />
              </div>
              <span className="text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-1 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">
                Envío 1-Clic
              </span>
            </div>
            <h3 className="text-xl font-extrabold tracking-tight">
              Envío Directo a Asesoría
            </h3>
            <p className="text-xs text-sky-100/80 mt-2 leading-relaxed">
              Sin descargar ni adjuntar manualmente. Envía directamente el paquete completo por email a tu gestor:
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-sky-200">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Libro contable en Excel (5 hojas con IVA y Resumen)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Ficheros nativos ContaSOL (<code>IVR.xlsx</code> e <code>IVS.xlsx</code>)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Todos los PDFs clasificados y adjuntos automáticamente</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Marca el trimestre como informado tras el envío</span>
              </li>
            </ul>
          </div>

          <div className="mt-6 pt-5 border-t border-sky-800/60 space-y-2">
            <button
              type="button"
              onClick={openEmailModal}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-extrabold text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25 active:scale-98 transition-all cursor-pointer"
            >
              <Send className="w-4 h-4 text-slate-950" />
              <span>Enviar directamente a Asesoría</span>
            </button>
            <a
              href={`/api/export/zip?ano=${selectedYear}&trimestre=${selectedQuarter}`}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-medium text-xs text-sky-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>O descargar paquete ZIP en este equipo ({(stats?.num_emitidas || 0) + (stats?.num_recibidas || 0)} PDFs)</span>
            </a>
          </div>
        </div>

        {/* Card 2: Solo Excel */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <span className="text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Revisión Visual
              </span>
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Libro de Facturas (.xlsx)
            </h3>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">
              Hoja de cálculo enriquecida con formatos de moneda, porcentajes, semáforo de deducibilidad y desglose fiscal.
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Hoja 1: Facturas Emitidas (Ventas)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Hoja 2: Facturas Recibidas (Gastos)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Hoja 3: Resumen de Liquidación Modelo 303/130</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Pestañas 4 y 5: Tablas ContaSOL integradas</span>
              </li>
            </ul>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100">
            <a
              href={`/api/export/excel?ano=${selectedYear}&trimestre=${selectedQuarter}`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-bold text-xs sm:text-sm bg-slate-900 hover:bg-slate-800 text-white shadow-sm active:scale-98 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Excel Asesoría (.xlsx)</span>
            </a>
          </div>
        </div>

        {/* Card 3: Formato Nativo ContaSOL */}
        <div className="bg-slate-900 text-white rounded-3xl p-6 sm:p-7 shadow-xl flex flex-col justify-between border border-slate-800">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                <Receipt className="w-6 h-6" />
              </div>
              <span className="text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                ContaSOL 1-Clic
              </span>
            </div>
            <h3 className="text-xl font-extrabold tracking-tight text-white">
              Importación ContaSOL
            </h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              Formato técnico estricto de Software DELSOL con cuentas del PGC (430/400/410/628/629), fechas DD/MM/AAAA y valores numéricos puros.
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span><strong>IVR.xlsx</strong>: Libro IVA Repercutido (Ventas)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span><strong>IVS.xlsx</strong>: Libro IVA Soportado (Gastos)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Mapeo automático de subcuentas contables</span>
              </li>
            </ul>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-800 space-y-2">
            <a
              href={`/api/export/contasol?ano=${selectedYear}&trimestre=${selectedQuarter}`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20 active:scale-98 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Libro ContaSOL (.xlsx)</span>
            </a>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`/api/export/contasol?ano=${selectedYear}&trimestre=${selectedQuarter}&tipo=ivr`}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                title="Descargar solo IVR.xlsx para ContaSOL"
              >
                <Download className="w-3 h-3 text-amber-400" />
                <span>Solo IVR (Ventas)</span>
              </a>
              <a
                href={`/api/export/contasol?ano=${selectedYear}&trimestre=${selectedQuarter}&tipo=ivs`}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                title="Descargar solo IVS.xlsx para ContaSOL"
              >
                <Download className="w-3 h-3 text-amber-400" />
                <span>Solo IVS (Gastos)</span>
              </a>
            </div>
          </div>
        </div>

      </div>

      {/* Direct Email Sender Box */}
      <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white rounded-3xl p-6 sm:p-7 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-2xl bg-white/10 text-purple-200 shrink-0">
              <Send className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold">Envío Directo Automatizado por Email</h3>
                <span className="text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full bg-purple-400/20 text-purple-200 border border-purple-400/30">
                  SMTP Pro
                </span>
              </div>
              <p className="text-xs text-purple-200/90 mt-1 max-w-xl leading-relaxed">
                Envía el paquete ZIP completo con todos los PDFs y el Libro Excel directamente a tu asesoría ({settings?.email_asesoria || 'Email no configurado'}) y marca automáticamente todas las facturas como <strong>Informadas a la asesoría</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openEmailModal}
              disabled={sendingEmail}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-sm bg-purple-500 hover:bg-purple-400 active:scale-95 text-white shadow-lg shadow-purple-500/30 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sendingEmail ? 'Enviando paquete ZIP...' : 'Enviar Email a Asesoría'}</span>
            </button>
          </div>
        </div>

        {emailResult && (
          <div className={`p-4 rounded-xl text-xs flex items-center gap-2.5 border backdrop-blur-md ${
            emailResult.success ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40' : 'bg-rose-500/20 text-rose-200 border-rose-500/40'
          }`}>
            {emailResult.success ? <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" /> : <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />}
            <span className="font-medium">{emailResult.message}</span>
          </div>
        )}
      </div>

      {/* Card 3: Email Assistant for Gestoría */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-4">
        
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-50 text-indigo-600">
              <Mail className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Redactor de Correo para tu Asesoría
              </h3>
              <p className="text-xs text-slate-500">
                Texto pre-redactado con el desglose de bases, IVAs y retenciones para enviar junto con el archivo ZIP.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              <SettingsIcon className="w-3.5 h-3.5" />
              <span>Editar datos del asesor</span>
            </Link>

            <button
              onClick={handleCopyEmail}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '¡Copiado!' : 'Copiar Texto'}</span>
            </button>

            <a
              href={mailtoUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Abrir en mi Email</span>
            </a>
          </div>
        </div>

        {/* Destinatario y Asunto Preview */}
        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-xs space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-500 w-16">Para:</span>
            <span className="font-mono text-slate-800">
              {settings?.email_asesoria || 'No configurado (puedes añadirlo en Configuración)'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-500 w-16">Asunto:</span>
            <span className="font-semibold text-slate-800">
              {emailSubject}
            </span>
          </div>
        </div>

        {/* Email Body Preformatted Box */}
        <pre className="p-4 rounded-2xl bg-slate-900 text-slate-100 font-mono text-xs whitespace-pre-wrap leading-relaxed overflow-x-auto max-h-72">
          {emailBody}
        </pre>

      </div>

      {/* Opción 7: Magic Links Portal for Gestoría */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-6">
        
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-sky-50 text-sky-600">
              <Link2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  Portal Seguro para Asesoría con «Enlaces Mágicos»
                </h3>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Sin Límites de Correo
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Genera enlaces directos y protegidos por PIN para que tu asesor consulte y descargue el ZIP o Excel en la nube local sin saturar el buzón.
              </p>
            </div>
          </div>
        </div>

        {/* Generator Form */}
        <form onSubmit={handleCreateToken} className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wide block">
            Generar Nuevo Acceso para Gestoría
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Periodo a Compartir</label>
              <div className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800">
                {selectedQuarter > 0 ? `${selectedQuarter}º Trimestre` : 'Todo el Año'} ({selectedYear})
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Nombre Asesoría / Gestor</label>
              <input
                type="text"
                placeholder={settings?.nombre_asesor || 'Ej: Asesoría Gómez'}
                value={portalName}
                onChange={(e) => setPortalName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">PIN Opcional de Protección</label>
              <input
                type="text"
                maxLength={8}
                placeholder="Ej: 1234 (opcional)"
                value={portalPin}
                onChange={(e) => setPortalPin(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Caducidad del Enlace</label>
              <select
                value={portalDays}
                onChange={(e) => setPortalDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
              >
                <option value={7}>7 días (Recomendado)</option>
                <option value={15}>15 días</option>
                <option value={30}>30 días (1 mes)</option>
                <option value={90}>90 días (1 trimestre)</option>
                <option value={0}>Sin caducidad</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={creatingToken}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs text-white bg-sky-600 hover:bg-sky-700 active:scale-95 shadow-md shadow-sky-600/30 transition-all disabled:opacity-50"
            >
              <Link2 className="w-4 h-4" />
              <span>{creatingToken ? 'Generando enlace...' : 'Generar Enlace Mágico'}</span>
            </button>
          </div>
        </form>

        {/* Existing Tokens List */}
        <div className="space-y-3">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
            Enlaces Mágicos Activos ({tokens.length})
          </span>

          {loadingTokens ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Cargando enlaces...
            </div>
          ) : tokens.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
              Aún no has generado ningún enlace para asesoría. Usa el formulario superior para crear el primero.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-3">Periodo</th>
                    <th className="py-2.5 px-3">Destinado a</th>
                    <th className="py-2.5 px-3">Seguridad</th>
                    <th className="py-2.5 px-3">Visitas</th>
                    <th className="py-2.5 px-3">Caducidad</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tokens.map((t) => {
                    const isExpired = t.fecha_expiracion && new Date(t.fecha_expiracion) < new Date();
                    const isCopied = copiedToken === t.token;

                    return (
                      <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 font-semibold text-slate-800">
                          {t.trimestre > 0 ? `${t.trimestre}T` : 'Anual'} {t.ano}
                        </td>
                        <td className="py-3 px-3 text-slate-700">
                          {t.nombre_gestor || 'Asesoría'}
                        </td>
                        <td className="py-3 px-3">
                          {t.pin_code ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                              <Lock className="w-3 h-3" /> PIN: {t.pin_code}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                              <Unlock className="w-3 h-3" /> Sin PIN
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600">
                          {t.visitas} {t.visitas === 1 ? 'visita' : 'visitas'}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-500 text-[11px]">
                          {t.fecha_expiracion ? new Date(t.fecha_expiracion).toLocaleDateString('es-ES') : 'Sin límite'}
                        </td>
                        <td className="py-3 px-3">
                          {isExpired ? (
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500">
                              Caducado
                            </span>
                          ) : t.activo ? (
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              Activo
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                              Revocado
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => copyPortalUrl(t.token)}
                              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors inline-flex items-center gap-1"
                              title="Copiar URL para enviar por WhatsApp o Email"
                            >
                              {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                              <span>{isCopied ? '¡Copiado!' : 'Copiar URL'}</span>
                            </button>
                            <a
                              href={`/portal/${t.token}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1 rounded-lg text-sky-600 hover:bg-sky-50 transition-colors"
                              title="Abrir como asesoría"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            {Boolean(t.activo) && !isExpired && (
                              <button
                                onClick={() => handleRevokeToken(t.token)}
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                                title="Revocar acceso inmediatamente"
                              >
                                Revocar
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteToken(t.id)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              title="Eliminar de la lista"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>

      {/* Modal: Enviar Cierre Fiscal Directamente a Asesoría */}
      <DirectEmailModal
        isOpen={isEmailModalOpen}
        onClose={() => setIsEmailModalOpen(false)}
        settings={settings}
        ano={selectedYear}
        trimestre={selectedQuarter}
        stats={stats}
        onSuccess={(result) => {
          setEmailResult({ success: true, message: result.message });
          fetchStats();
        }}
      />

    </div>
  );
}
