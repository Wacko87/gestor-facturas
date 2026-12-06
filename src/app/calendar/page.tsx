'use client';

import React, { useState, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, 
  AlertTriangle, 
  Clock, 
  CheckCircle2, 
  ArrowDownRight, 
  ArrowUpRight, 
  Filter, 
  Receipt, 
  ExternalLink,
  CalendarCheck,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  Landmark
} from 'lucide-react';
import { CalendarInvoiceEvent } from '@/lib/types';

export default function CalendarPage() {
  const [activeTab, setActiveTab] = useState<'recibida' | 'emitida'>('recibida');
  const [events, setEvents] = useState<CalendarInvoiceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(0); // 0 = all
  const [onlyPending, setOnlyPending] = useState(false);

  const fetchCalendar = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.append('tipo', activeTab);
      params.append('ano', String(selectedYear));
      if (selectedMonth > 0) {
        params.append('mes', String(selectedMonth));
      }
      const res = await fetch(`/api/calendar?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setEvents(data.events || []);
      }
    } catch (err) {
      console.error('Error fetching calendar:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalendar();
  }, [activeTab, selectedYear, selectedMonth]);

  const filteredEvents = onlyPending
    ? events.filter((e) => e.estado_pago === 'pendiente')
    : events;

  const vencidas = filteredEvents.filter((e) => e.vencida);
  const proximas7Dias = filteredEvents.filter((e) => e.dias_restantes >= 0 && e.dias_restantes <= 7 && e.estado_pago === 'pendiente');
  const totalPendiente = filteredEvents
    .filter((e) => e.estado_pago === 'pendiente')
    .reduce((sum, e) => sum + e.total, 0);

  // AEAT deadlines calculation
  const getNextAeatDeadline = () => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const deadlines = [
      { name: '1T (Enero - Marzo)', date: new Date(currentYear, 3, 20), label: '20 de Abril' },
      { name: '2T (Abril - Junio)', date: new Date(currentYear, 6, 20), label: '20 de Julio' },
      { name: '3T (Julio - Septiembre)', date: new Date(currentYear, 9, 20), label: '20 de Octubre' },
      { name: '4T (Octubre - Diciembre)', date: new Date(currentYear + 1, 0, 30), label: '30 de Enero' },
    ];

    for (const d of deadlines) {
      d.date.setHours(23, 59, 59, 999);
      if (d.date.getTime() >= now.getTime()) {
        const diffDays = Math.ceil((d.date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        return { ...d, diffDays };
      }
    }
    return { name: '1T', label: '20 de Abril', diffDays: 0 };
  };

  const nextAeat = getNextAeatDeadline();

  const handleTogglePayment = async (id: number, currentStatus: string) => {
    const nextStatus = currentStatus === 'pagada' ? 'pendiente' : 'pagada';
    try {
      const res = await fetch(`/api/invoices/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado_pago: nextStatus }),
      });
      if (res.ok) {
        fetchCalendar();
      }
    } catch (err) {
      console.error('Error toggling payment status:', err);
    }
  };

  const meses = [
    { num: 0, nombre: 'Todos los meses' },
    { num: 1, nombre: 'Enero' },
    { num: 2, nombre: 'Febrero' },
    { num: 3, nombre: 'Marzo' },
    { num: 4, nombre: 'Abril' },
    { num: 5, nombre: 'Mayo' },
    { num: 6, nombre: 'Junio' },
    { num: 7, nombre: 'Julio' },
    { num: 8, nombre: 'Agosto' },
    { num: 9, nombre: 'Septiembre' },
    { num: 10, nombre: 'Octubre' },
    { num: 11, nombre: 'Noviembre' },
    { num: 12, nombre: 'Diciembre' },
  ];

  return (
    <div className="space-y-8 pb-16">
      
      {/* Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <CalendarCheck className="w-7 h-7 text-sky-600" />
            Calendarios de Vencimientos
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Control de fechas límite de pago a proveedores y seguimiento de cobros a clientes.
          </p>
        </div>

        {/* Year and Month Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 shadow-sm focus:ring-2 focus:ring-sky-500"
          >
            {[2026, 2025, 2024].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-700 shadow-sm focus:ring-2 focus:ring-sky-500"
          >
            {meses.map((m) => (
              <option key={m.num} value={m.num}>{m.nombre}</option>
            ))}
          </select>

          <button
            onClick={() => setOnlyPending(!onlyPending)}
            className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
              onlyPending
                ? 'bg-amber-500 text-white border-amber-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            Solo pendientes
          </button>
        </div>
      </div>

      {/* AEAT Tax Countdown Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-5 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
            <Landmark className="w-6 h-6 text-indigo-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                Calendario Fiscal Hacienda (AEAT)
              </span>
              <span className="text-xs text-indigo-300">Modelos 303 (IVA) y 130 (IRPF)</span>
            </div>
            <h3 className="text-lg font-bold text-white mt-1">
              Próximo cierre fiscal: <span className="text-sky-300">{nextAeat.name}</span> hasta el {nextAeat.label}
            </h3>
          </div>
        </div>
        <div className="bg-white/10 backdrop-blur-md rounded-xl px-4 py-2 border border-white/10 text-center shrink-0">
          <div className="text-2xl font-black text-amber-300">{nextAeat.diffDays} días</div>
          <div className="text-xs text-indigo-200">restantes para liquidar</div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-red-200 p-4 shadow-sm bg-gradient-to-br from-red-50/50 to-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-red-700">Facturas Vencidas</span>
            <AlertTriangle className="w-5 h-5 text-red-500" />
          </div>
          <div className="text-2xl font-black text-red-700 mt-2">{vencidas.length}</div>
          <div className="text-xs text-red-600 mt-0.5">Requieren atención inmediata</div>
        </div>

        <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-sm bg-gradient-to-br from-amber-50/50 to-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Vencen en 7 días</span>
            <Clock className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-700 mt-2">{proximas7Dias.length}</div>
          <div className="text-xs text-amber-600 mt-0.5">Próximos compromisos</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total {activeTab === 'recibida' ? 'por pagar' : 'por cobrar'}
            </span>
            {activeTab === 'recibida' ? (
              <TrendingDown className="w-5 h-5 text-rose-500" />
            ) : (
              <TrendingUp className="w-5 h-5 text-emerald-500" />
            )}
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{totalPendiente.toFixed(2)} €</div>
          <div className="text-xs text-slate-500 mt-0.5">En estado pendiente</div>
        </div>
      </div>

      {/* Dual Calendar Tabs */}
      <div className="border-b border-slate-200 flex gap-4">
        <button
          onClick={() => setActiveTab('recibida')}
          className={`pb-3 px-2 font-bold text-base flex items-center gap-2 border-b-2 transition-all ${
            activeTab === 'recibida'
              ? 'border-rose-600 text-rose-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ArrowDownRight className="w-5 h-5 text-rose-600" />
          1. Calendario de Pagos a Proveedores (Compras)
        </button>

        <button
          onClick={() => setActiveTab('emitida')}
          className={`pb-3 px-2 font-bold text-base flex items-center gap-2 border-b-2 transition-all ${
            activeTab === 'emitida'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ArrowUpRight className="w-5 h-5 text-emerald-600" />
          2. Calendario de Cobros a Clientes (Ventas)
        </button>
      </div>

      {/* Events List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-slate-400">
            <Clock className="w-8 h-8 animate-spin mx-auto text-sky-600 mb-2" />
            Cargando vencimientos contables...
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="py-16 text-center text-slate-500">
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
            <h4 className="font-bold text-slate-800">No hay vencimientos en este periodo</h4>
            <p className="text-sm text-slate-500 mt-1">
              {onlyPending ? 'Todas las facturas están al día o pagadas.' : 'No constan facturas con los filtros seleccionados.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredEvents.map((e) => {
              const isOverdue = e.vencida;
              const isUrgent = e.dias_restantes >= 0 && e.dias_restantes <= 7 && e.estado_pago === 'pendiente';
              const isPaid = e.estado_pago === 'pagada';

              return (
                <div
                  key={e.id}
                  className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    isOverdue 
                      ? 'bg-rose-50/40 hover:bg-rose-50/70' 
                      : isUrgent 
                      ? 'bg-amber-50/40 hover:bg-amber-50/70' 
                      : 'hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-start gap-4">
                    {/* Badge Icon */}
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        isPaid
                          ? 'bg-emerald-100 text-emerald-700'
                          : isOverdue
                          ? 'bg-red-100 text-red-700'
                          : isUrgent
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-sky-100 text-sky-700'
                      }`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="w-6 h-6" />
                      ) : isOverdue ? (
                        <AlertTriangle className="w-6 h-6" />
                      ) : (
                        <CalendarIcon className="w-6 h-6" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-base">{e.contraparte}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                          {e.cif}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          Nº {e.numero_factura}
                        </span>
                      </div>

                      <div className="flex items-center gap-4 text-xs text-slate-500 mt-1 flex-wrap">
                        <span>Emisión: <b>{e.fecha_emision}</b></span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          Vencimiento: <b className="text-slate-800">{e.fecha_vencimiento}</b>
                        </span>
                        <span>•</span>
                        {isPaid ? (
                          <span className="text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {activeTab === 'recibida' ? 'Pagada' : 'Cobrada'}
                          </span>
                        ) : isOverdue ? (
                          <span className="text-red-700 font-bold bg-red-100 px-2 py-0.5 rounded border border-red-200">
                            ¡Vencida hace {Math.abs(e.dias_restantes)} días!
                          </span>
                        ) : isUrgent ? (
                          <span className="text-amber-700 font-bold bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                            Vence en {e.dias_restantes} días
                          </span>
                        ) : (
                          <span className="text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                            Vence en {e.dias_restantes} días
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Amount and Action */}
                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <div className="text-right">
                      <div className="text-lg font-black text-slate-900">{e.total.toFixed(2)} €</div>
                      <div className="text-xs text-slate-400 capitalize">{e.estado_pago}</div>
                    </div>

                    <button
                      onClick={() => handleTogglePayment(e.id, e.estado_pago)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                        isPaid
                          ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                          : activeTab === 'recibida'
                          ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-sm'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-sm'
                      }`}
                    >
                      {isPaid 
                        ? 'Desmarcar' 
                        : (activeTab === 'recibida' ? 'Marcar Pagada' : 'Marcar Cobrada')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}
