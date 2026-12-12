'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  FileCheck2, 
  Archive, 
  ArrowRight, 
  PlusCircle, 
  Calendar, 
  Download, 
  Eye, 
  Building2, 
  Receipt, 
  FileSpreadsheet, 
  AlertCircle, 
  Clock, 
  CheckCircle2,
  PiggyBank,
  CalendarCheck,
  BarChart3,
  Coins,
  Printer
} from 'lucide-react';
import { Invoice, QuarterStats, FiscalHucha } from '@/lib/types';
import InvoiceDetailModal from '@/components/InvoiceDetailModal';
import CashflowChart, { MonthlyCashflowPoint, QuarterlySummaryItem } from '@/components/CashflowChart';

export default function DashboardPage() {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<number>(0); // 0 = Todo el año
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [stats, setStats] = useState<QuarterStats | null>(null);
  const [hucha, setHucha] = useState<FiscalHucha | null>(null);
  const [monthlyCashflow, setMonthlyCashflow] = useState<MonthlyCashflowPoint[]>([]);
  const [quarterlySummary, setQuarterlySummary] = useState<QuarterlySummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Set default current quarter on mount
  useEffect(() => {
    const month = new Date().getMonth() + 1;
    let q = 1;
    if (month >= 1 && month <= 3) q = 1;
    else if (month >= 4 && month <= 6) q = 2;
    else if (month >= 7 && month <= 9) q = 3;
    else q = 4;
    setSelectedQuarter(q);
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const qParam = selectedQuarter > 0 ? `&trimestre=${selectedQuarter}` : '';
      const [resInvoices, resAnalytics] = await Promise.all([
        fetch(`/api/invoices?ano=${selectedYear}${qParam}`),
        fetch(`/api/analytics?ano=${selectedYear}${qParam}`),
      ]);

      const data = await resInvoices.json();
      if (data.success) {
        setInvoices(data.invoices || []);
        setStats(data.stats || null);
      }

      const analyticsData = await resAnalytics.json();
      if (analyticsData.success) {
        setHucha(analyticsData.hucha || null);
        setMonthlyCashflow(analyticsData.analytics?.monthlyCashflow || []);
        setQuarterlySummary(analyticsData.analytics?.quarterly || []);
      }
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedYear, selectedQuarter]);

  const quarters = [
    { id: 1, label: '1T (Ene - Mar)' },
    { id: 2, label: '2T (Abr - Jun)' },
    { id: 3, label: '3T (Jul - Sep)' },
    { id: 4, label: '4T (Oct - Dic)' },
    { id: 0, label: 'Todo el Año' },
  ];

  const handleInvoiceUpdated = (updated: Invoice) => {
    setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
    fetchData();
  };

  const handleTogglePayment = async (e: React.MouseEvent, inv: Invoice) => {
    e.stopPropagation();
    const prevStatus = inv.estado_pago;
    const nextStatus = prevStatus === 'pagada' ? 'pendiente' : 'pagada';

    // 1. Optimistic Update: Instant feedback without awaiting network roundtrip
    setInvoices((prev) =>
      prev.map((item) =>
        item.id === inv.id ? { ...item, estado_pago: nextStatus as any } : item
      )
    );

    try {
      const res = await fetch(`/api/invoices/${inv.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado_pago: nextStatus }),
      });
      if (!res.ok) {
        throw new Error('Error al actualizar estado en el servidor');
      }
    } catch (err) {
      console.error('Error toggling payment status (reverting):', err);
      // Revert on failure
      setInvoices((prev) =>
        prev.map((item) =>
          item.id === inv.id ? { ...item, estado_pago: prevStatus as any } : item
        )
      );
    }
  };

  const handleInvoiceDeleted = (id: number) => {
    setInvoices((prev) => prev.filter((inv) => inv.id !== id));
    fetchData();
  };

  return (
    <div className="space-y-8">
      
      {/* Top Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <span>Control Fiscal y Asesoría</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold border border-slate-200">
              {selectedYear}
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Estado de ingresos, gastos y cálculo previo de impuestos para tu gestor
          </p>
        </div>

        {/* Period Selector Tabs */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {quarters.map((q) => (
            <button
              key={q.id}
              onClick={() => setSelectedQuarter(q.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                selectedQuarter === q.id
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Ingresos */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Ingresos</span>
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              {stats ? stats.total_ingresos_total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0,00'} €
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center justify-between">
              <span>Base: {stats?.total_ingresos_base.toFixed(2)} €</span>
              <span className="font-medium text-emerald-600">{stats?.num_emitidas || 0} facturas</span>
            </div>
          </div>
        </div>

        {/* Gastos */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Gastos</span>
            <span className="p-2 rounded-xl bg-rose-50 text-rose-600">
              <TrendingDown className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              {stats ? stats.total_gastos_total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0,00'} €
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center justify-between">
              <span>Base: {stats?.total_gastos_base.toFixed(2)} €</span>
              <span className="font-medium text-rose-600">{stats?.num_recibidas || 0} facturas</span>
            </div>
          </div>
        </div>

        {/* Resultado Neto */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Rendimiento Neto</span>
            <span className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <DollarSign className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <div className={`text-2xl font-black ${(stats?.resultado_neto || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
              {stats ? stats.resultado_neto.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0,00'} €
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Base Ingresos - Base Gastos
            </div>
          </div>
        </div>

        {/* Estimación Modelo 303 (IVA) */}
        <div className={`p-5 rounded-2xl border shadow-sm transition-shadow ${
          (stats?.balance_iva || 0) > 0
            ? 'bg-amber-50/70 border-amber-200'
            : 'bg-emerald-50/70 border-emerald-200'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Modelo 303 (IVA Est.)</span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
              (stats?.balance_iva || 0) > 0
                ? 'bg-amber-200 text-amber-900'
                : 'bg-emerald-200 text-emerald-900'
            }`}>
              {(stats?.balance_iva || 0) > 0 ? 'A Pagar' : 'A Compensar'}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              {stats ? Math.abs(stats.balance_iva).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0,00'} €
            </div>
            <div className="text-xs text-slate-600 mt-1 flex justify-between">
              <span>Repercutido: {stats?.total_ingresos_iva.toFixed(2)} €</span>
              <span>Soportado: {stats?.total_gastos_iva.toFixed(2)} €</span>
            </div>
          </div>
        </div>

      </div>

      {/* Flujo de Caja Mensual & Previsión Trimestral */}
      <CashflowChart
        year={selectedYear}
        data={monthlyCashflow}
        quarterly={quarterlySummary}
        selectedQuarter={selectedQuarter}
        onSelectQuarter={setSelectedQuarter}
      />

      {/* Hucha de Hacienda & Dynamic Shortcuts Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        
        {/* Hucha Widget */}
        <div className="lg:col-span-2 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white shadow-md border border-indigo-900/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              <PiggyBank className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/20">
                  Hucha de Hacienda (Proyección)
                </span>
                <span className="text-xs text-indigo-300">Modelos 303 + 130</span>
              </div>
              <h3 className="text-xl font-black text-white mt-1">
                {hucha ? `${hucha.total_reserva_hacienda.toFixed(2)} €` : '0.00 €'} <span className="text-xs text-indigo-200 font-normal">a reservar</span>
              </h3>
              <p className="text-xs text-indigo-300/80 mt-0.5">
                IVA por ingresar: <b>{hucha?.reserva_iva.toFixed(2) || '0.00'} €</b> | IRPF estimado: <b>{hucha?.reserva_irpf.toFixed(2) || '0.00'} €</b>
              </p>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3 sm:text-right border border-white/10 shrink-0 w-full sm:w-auto">
            <span className="text-[11px] text-emerald-300 font-bold uppercase block">Dinero Real Disponible</span>
            <span className="text-xl font-black text-emerald-300">
              {hucha ? `${hucha.dinero_disponible_real.toFixed(2)} €` : '0.00 €'}
            </span>
            <span className="text-[10px] text-indigo-200 block">Limpio en tu bolsillo</span>
          </div>
        </div>

        {/* Shortcuts Widget */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">Acceso Rápido</span>
          
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/calendar"
              className="p-3 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-left transition-all group"
            >
              <CalendarCheck className="w-5 h-5 text-sky-600 mb-1 group-hover:scale-110 transition-transform" />
              <div className="text-xs font-bold text-slate-900">Vencimientos</div>
              <div className="text-[10px] text-slate-500">Cobros y pagos</div>
            </Link>

            <Link
              href="/analytics"
              className="p-3 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-left transition-all group"
            >
              <BarChart3 className="w-5 h-5 text-indigo-600 mb-1 group-hover:scale-110 transition-transform" />
              <div className="text-xs font-bold text-slate-900">Analítica & BI</div>
              <div className="text-[10px] text-slate-500">Gastos y productos</div>
            </Link>
          </div>
        </div>

      </div>

      {/* Cierre de Trimestre Asesoría Banner */}
      <div className="bg-gradient-to-r from-sky-900 via-indigo-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-radial-gradient opacity-10 pointer-events-none" />
        
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-sky-200 text-xs font-medium backdrop-blur-sm border border-white/10">
              <Archive className="w-3.5 h-3.5" />
              <span>Automatización de Cierre Trimestral</span>
            </div>
            {stats && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 text-amber-200 text-xs font-bold backdrop-blur-sm border border-amber-400/30">
                <Clock className="w-3 h-3 text-amber-300" />
                <span>{stats.num_pendientes} pendientes de enviar a gestoría</span>
              </div>
            )}
            {stats && (stats.num_pendientes_imprimir || 0) > 0 && (
              <Link
                href="/invoices?tipo=recibida&impresa=0"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 text-emerald-200 text-xs font-bold backdrop-blur-sm border border-emerald-400/30 transition-colors"
              >
                <Printer className="w-3 h-3 text-emerald-300" />
                <span>{stats.num_pendientes_imprimir} recibidas sin imprimir</span>
              </Link>
            )}
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            ¿Hora de mandar las facturas a la gestoría?
          </h2>
          <p className="mt-2 text-sm text-sky-100 leading-relaxed">
            Genera en un solo clic el paquete completo del {selectedQuarter > 0 ? `Trimestre ${selectedQuarter} (T${selectedQuarter})` : 'Ejercicio'} con todos los PDFs renombrados con nomenclatura oficial y el Libro de Ingresos y Gastos en Excel listo para el programa contable del asesor.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a
              href={`/api/export/zip?ano=${selectedYear}&trimestre=${selectedQuarter}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm bg-sky-500 hover:bg-sky-400 active:scale-95 text-white shadow-lg shadow-sky-500/30 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Paquete Gestoría (ZIP)</span>
            </a>

            <a
              href={`/api/export/excel?ano=${selectedYear}&trimestre=${selectedQuarter}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm bg-white/10 hover:bg-white/20 active:scale-95 text-white backdrop-blur-sm border border-white/20 transition-all"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Solo Excel (.xlsx)</span>
            </a>

            <Link
              href="/export"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold text-sky-200 hover:text-white transition-colors"
            >
              <span>Ver opciones y preparar email</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>

      {/* Invoices List / Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        
        {/* Table Header */}
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Facturas del Periodo ({invoices.length})
            </h3>
            <p className="text-xs text-slate-500">
              Haz clic en cualquier factura para ver el PDF adjunto, editar o corregir datos
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/invoices"
              className="text-xs font-semibold text-sky-600 hover:text-sky-800 hover:underline px-2 py-1"
            >
              Ver todas con filtros avanzados &rarr;
            </Link>
            <Link
              href="/upload"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700 transition-colors"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Subir</span>
            </Link>
          </div>
        </div>

        {/* Invoices Table Body */}
        {loading ? (
          <div className="p-12 text-center text-slate-400">
            <div className="w-8 h-8 border-2 border-sky-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm">Cargando facturas...</p>
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Receipt className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <h4 className="text-sm font-bold text-slate-700">No hay facturas registradas en este periodo</h4>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Sube tus facturas emitidas o recibidas en PDF o foto. La IA extraerá los importes y datos fiscales automáticamente.
            </p>
            <Link
              href="/upload"
              className="inline-flex items-center gap-2 mt-4 px-4 py-2 rounded-xl text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-sm shadow-sky-600/30 transition-all"
            >
              <PlusCircle className="w-4 h-4" />
              Subir mi primera factura
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Nº Factura</th>
                  <th className="py-3 px-4">Emisor / Contraparte</th>
                  <th className="py-3 px-4">Categoría</th>
                  <th className="py-3 px-4 text-right">Base</th>
                  <th className="py-3 px-4 text-right">IVA</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-center">Fiscal</th>
                  <th className="py-3 px-4 text-center">Pago</th>
                  <th className="py-3 px-4 text-center">Asesoría</th>
                  <th className="py-3 px-4 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.slice(0, 15).map((inv) => {
                  const isEmitida = inv.tipo === 'emitida';
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => {
                        setSelectedInvoice(inv);
                        setIsModalOpen(true);
                      }}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors group"
                    >
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                          isEmitida 
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                            : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                        }`}>
                          {isEmitida ? 'Emitida' : 'Recibida'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-mono text-xs">
                        {inv.fecha}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 text-xs">
                        {inv.numero_factura}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 text-xs">
                          {isEmitida ? (inv.receptor_nombre || 'Cliente') : inv.emisor_nombre}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {isEmitida ? (inv.receptor_cif || '-') : inv.emisor_cif}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-xs">
                        {inv.categoria}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600 font-mono text-xs">
                        {inv.base_imponible.toFixed(2)} €
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 font-mono text-xs">
                        {inv.cuota_iva.toFixed(2)} € ({inv.tipo_iva < 0 ? 'Múltiple' : `${inv.tipo_iva}%`})
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900 font-mono text-xs">
                        {inv.total.toFixed(2)} €
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span 
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            inv.deducibilidad === 'ticket_simplificado'
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : inv.deducibilidad === 'parcial'
                              ? 'bg-orange-100 text-orange-800 border border-orange-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {inv.deducibilidad === 'ticket_simplificado' ? '🟡 Ticket' : inv.deducibilidad === 'parcial' ? '🟠 Parcial' : '🟢 100%'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => handleTogglePayment(e, inv)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all border shadow-xs cursor-pointer ${
                            inv.estado_pago === 'pagada'
                              ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                              : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                          }`}
                          title={inv.estado_pago === 'pagada' ? 'Factura pagada. Clic para marcar como pendiente.' : 'Factura pendiente de pago. Clic para marcar como pagada.'}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${inv.estado_pago === 'pagada' ? 'bg-slate-500' : 'bg-amber-500'}`} />
                          <span>{inv.estado_pago === 'pagada' ? 'Pagada' : 'Pendiente'}</span>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          inv.informada_asesoria
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {inv.informada_asesoria ? (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span>Informada</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3 text-amber-600" />
                              <span>Pendiente</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          className="p-1.5 rounded-lg text-slate-400 group-hover:text-sky-600 group-hover:bg-sky-50 transition-colors"
                          title="Ver detalle"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

      </div>

      {/* Invoice Detail & Edit Modal */}
      <InvoiceDetailModal
        invoice={selectedInvoice}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onUpdate={handleInvoiceUpdated}
        onDelete={handleInvoiceDeleted}
      />

    </div>
  );
}
