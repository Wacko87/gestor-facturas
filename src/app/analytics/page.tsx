'use client';

import React, { useState, useEffect } from 'react';
import { 
  BarChart3, 
  PiggyBank, 
  Search, 
  TrendingUp, 
  TrendingDown, 
  ShieldAlert, 
  CheckCircle2, 
  Package, 
  Building2, 
  Coins, 
  Layers, 
  ArrowUpRight, 
  ArrowDownRight,
  Filter,
  Sparkles,
  AlertTriangle,
  Zap,
  Calendar,
  ArrowRight
} from 'lucide-react';
import { FiscalHucha, SubscriptionPriceAlert, YearOverYearComparison } from '@/lib/types';

export default function AnalyticsPage() {
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedQuarter, setSelectedQuarter] = useState<number>(0); // 0 = year total
  const [data, setData] = useState<any>(null);
  const [hucha, setHucha] = useState<FiscalHucha | null>(null);
  const [subscriptionAlerts, setSubscriptionAlerts] = useState<SubscriptionPriceAlert[]>([]);
  const [yoy, setYoy] = useState<YearOverYearComparison | null>(null);
  const [loading, setLoading] = useState(true);

  // Product search state
  const [searchQuery, setSearchQuery] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [searchingProducts, setSearchingProducts] = useState(false);

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.append('ano', String(selectedYear));
      if (selectedQuarter > 0) {
        params.append('trimestre', String(selectedQuarter));
      }
      
      const [resAnalytics, resYoy] = await Promise.all([
        fetch(`/api/analytics?${params.toString()}`),
        fetch(`/api/analytics/yoy?ano=${selectedYear}&anoAnterior=${selectedYear - 1}`),
      ]);

      const json = await resAnalytics.json();
      if (json.success) {
        setData(json.analytics);
        setHucha(json.hucha);
      }

      const jsonYoy = await resYoy.json();
      if (jsonYoy.success) {
        setSubscriptionAlerts(jsonYoy.subscriptionAlerts || []);
        setYoy(jsonYoy.yoy || null);
      }
    } catch (err) {
      console.error('Error fetching analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, [selectedYear, selectedQuarter]);

  const handleSearchProducts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearchingProducts(true);
    try {
      const res = await fetch(`/api/products?q=${encodeURIComponent(searchQuery.trim())}`);
      const json = await res.json();
      if (json.success) {
        setProductResults(json.items || []);
      }
    } catch (err) {
      console.error('Error searching products:', err);
    } finally {
      setSearchingProducts(false);
    }
  };

  return (
    <div className="space-y-8 pb-16">
      
      {/* Header & Year/Quarter Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <BarChart3 className="w-7 h-7 text-indigo-600" />
            Analítica de Negocio & Hucha de Hacienda
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Métricas de rentabilidad, desglose de costes, reservas tributarias y buscador de productos comprados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 shadow-sm focus:ring-2 focus:ring-indigo-500"
          >
            {[2026, 2025, 2024].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(Number(e.target.value))}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 shadow-sm focus:ring-2 focus:ring-indigo-500"
          >
            <option value={0}>Todo el Año</option>
            <option value={1}>1º Trimestre (1T)</option>
            <option value={2}>2º Trimestre (2T)</option>
            <option value={3}>3º Trimestre (3T)</option>
            <option value={4}>4º Trimestre (4T)</option>
          </select>
        </div>
      </div>

      {/* HUCHA DE HACIENDA (OPTION 2) */}
      {hucha && (
        <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-900/50 relative overflow-hidden">
          {/* Subtle background glow */}
          <div className="absolute -right-16 -top-16 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -left-16 -bottom-16 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-white/10">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shadow-inner">
                <PiggyBank className="w-8 h-8" />
              </div>
              <div>
                <span className="text-xs uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  Hucha Fiscal Inteligente
                </span>
                <h2 className="text-2xl font-black text-white mt-1">
                  Reserva Tributaria Estimada ({selectedQuarter > 0 ? `${selectedQuarter}T` : 'Año'} {selectedYear})
                </h2>
                <p className="text-xs text-indigo-200 mt-0.5">
                  Previsión para no descapitalizarse al liquidar con Hacienda (Modelos 303 y 130).
                </p>
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/10 text-right shrink-0">
              <div className="text-xs text-amber-200 uppercase font-semibold">Total Hucha a Reservar</div>
              <div className="text-3xl font-black text-amber-300 mt-0.5">
                {hucha.total_reserva_hacienda.toFixed(2)} €
              </div>
              <div className="text-xs text-indigo-300 mt-0.5">Dinero intocable de la AEAT</div>
            </div>
          </div>

          {/* Hucha breakdown grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6">
            <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
              <div className="flex items-center justify-between text-xs text-indigo-200">
                <span>Reserva IVA (Modelo 303)</span>
                <Coins className="w-4 h-4 text-sky-400" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">{hucha.reserva_iva.toFixed(2)} €</div>
              <p className="text-xs text-indigo-300/80 mt-1">
                IVA Repercutido cobrado menos IVA Soportado de facturas deducibles.
              </p>
            </div>

            <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
              <div className="flex items-center justify-between text-xs text-indigo-200">
                <span>Reserva IRPF (Modelo 130)</span>
                <Coins className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">{hucha.reserva_irpf.toFixed(2)} €</div>
              <p className="text-xs text-indigo-300/80 mt-1">
                20% sobre el rendimiento neto (Ingresos - Gastos), descontando retenciones.
              </p>
            </div>

            <div className="bg-emerald-500/10 rounded-2xl p-4 border border-emerald-400/20">
              <div className="flex items-center justify-between text-xs text-emerald-300 font-semibold">
                <span>Dinero Real Disponible (Limpio)</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-black text-emerald-300 mt-2">
                {hucha.dinero_disponible_real.toFixed(2)} €
              </div>
              <p className="text-xs text-emerald-200/80 mt-1">
                Beneficio real neto en caja tras apartar los impuestos de Hacienda.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* PRODUCT & ITEM SEARCH EXPLORER */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900">Buscador de Productos y Líneas de Factura</h3>
            <p className="text-xs text-slate-500">
              Encuentra qué compraste o vendiste, cuándo, a quién y a qué precio unitario.
            </p>
          </div>
        </div>

        <form onSubmit={handleSearchProducts} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar producto, suscripción, servicio (ej: 'disco ssd', 'abono transporte', 'cable', 'licencia')..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-sky-500 outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searchingProducts}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm rounded-xl shadow-sm transition-all"
          >
            {searchingProducts ? 'Buscando...' : 'Buscar'}
          </button>
        </form>

        {productResults.length > 0 && (
          <div className="border border-slate-200 rounded-xl overflow-hidden mt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="p-3">Producto / Concepto</th>
                    <th className="p-3">Cantidad</th>
                    <th className="p-3">Precio Unitario</th>
                    <th className="p-3">Total Línea</th>
                    <th className="p-3">Fecha</th>
                    <th className="p-3">Empresa / Contraparte</th>
                    <th className="p-3">Nº Factura</th>
                    <th className="p-3">Tipo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productResults.map((item) => (
                    <tr key={item.item_id} className="hover:bg-slate-50/80">
                      <td className="p-3 font-medium text-slate-900">{item.descripcion}</td>
                      <td className="p-3 text-slate-600 font-mono">{item.cantidad}</td>
                      <td className="p-3 text-slate-600 font-mono">{item.precio_unitario.toFixed(2)} €</td>
                      <td className="p-3 font-bold text-slate-900 font-mono">{item.total_linea.toFixed(2)} €</td>
                      <td className="p-3 text-slate-500">{item.fecha}</td>
                      <td className="p-3 text-slate-700 font-medium">
                        {item.tipo === 'emitida' ? (item.receptor_nombre || 'Cliente') : item.emisor_nombre}
                      </td>
                      <td className="p-3 text-slate-500 font-mono">{item.numero_factura}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-semibold ${
                            item.tipo === 'emitida'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {item.tipo === 'emitida' ? 'Venta' : 'Compra'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* BUSINESS INTELLIGENCE CARDS */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Expenses by Category */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-600" />
              Distribución de Gastos por Categoría
            </h3>

            {data.categoryExpenses.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">No hay gastos registrados en este periodo.</p>
            ) : (
              <div className="space-y-3">
                {(() => {
                  const maxTotal = Math.max(...data.categoryExpenses.map((c: any) => c.total_gasto), 1);
                  return data.categoryExpenses.map((cat: any) => {
                    const pct = Math.round((cat.total_gasto / maxTotal) * 100);
                    return (
                      <div key={cat.categoria} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{cat.categoria}</span>
                          <span className="font-bold text-slate-900 font-mono">{cat.total_gasto.toFixed(2)} € ({cat.count})</span>
                        </div>
                        <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-indigo-600 h-2 rounded-full transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>

          {/* Deductibility Audit Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              Auditoría de Deducibilidad Fiscal (Compras)
            </h3>

            <div className="space-y-3">
              {data.auditDeducibilidad.map((audit: any) => {
                const isTicket = audit.status === 'ticket_simplificado';
                const isTotal = audit.status === 'total';
                return (
                  <div
                    key={audit.status}
                    className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
                      isTicket
                        ? 'bg-amber-50/50 border-amber-200'
                        : isTotal
                        ? 'bg-emerald-50/50 border-emerald-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full ${
                            isTicket ? 'bg-amber-500' : isTotal ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        <span className="font-bold text-sm text-slate-900 capitalize">
                          {isTicket ? 'Tickets Simplificados (Sin CIF)' : isTotal ? 'Facturas Completas Deducibles' : 'Deducibilidad Parcial'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {isTicket
                          ? 'IVA no deducible en Modelo 303 (solo deducible en IRPF).'
                          : '100% deducibles en Modelo 303 e IRPF.'}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-base font-black text-slate-900">{audit.total_importe.toFixed(2)} €</div>
                      <div className="text-xs text-slate-500 font-mono">{audit.count} facturas ({audit.total_iva.toFixed(2)} € IVA)</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top Suppliers */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-rose-600" />
              Top Proveedores (Mayores Gastos)
            </h3>
            <div className="divide-y divide-slate-100">
              {data.topSuppliers.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">No hay compras registradas.</p>
              ) : (
                data.topSuppliers.map((s: any, idx: number) => (
                  <div key={s.emisor_cif || idx} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{s.emisor_nombre}</div>
                      <div className="text-xs text-slate-400 font-mono">{s.emisor_cif} • {s.count} facturas</div>
                    </div>
                    <div className="text-sm font-bold text-slate-900 font-mono">
                      {s.total_facturado.toFixed(2)} €
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Top Clients */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-600" />
              Top Clientes (Mayores Ingresos)
            </h3>
            <div className="divide-y divide-slate-100">
              {data.topClients.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">No hay ventas registradas.</p>
              ) : (
                data.topClients.map((c: any, idx: number) => (
                  <div key={c.receptor_cif || idx} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{c.cliente}</div>
                      <div className="text-xs text-slate-400 font-mono">{c.receptor_cif || 'Sin CIF'} • {c.count} facturas</div>
                    </div>
                    <div className="text-sm font-bold text-slate-900 font-mono">
                      {c.total_ingreso.toFixed(2)} €
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>
      )}

      {/* OPTION 4: DETECTOR DE SUBIDAS EN SUSCRIPCIONES Y SERVICIOS RECURRENTES */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  Radar Anti-Inflación
                </span>
                <span className="text-xs text-slate-500">Detector de Variación de Costes</span>
              </div>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                Detector de Subidas de Precio en Suscripciones y Proveedores Recurrentes
              </h3>
            </div>
          </div>
          <span className="text-xs text-slate-400 font-medium">
            {subscriptionAlerts.length} proveedores recurrentes analizados
          </span>
        </div>

        {subscriptionAlerts.length === 0 ? (
          <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl">
            <p className="text-sm font-medium">No hay suficientes facturas recurrentes de un mismo proveedor aún.</p>
            <p className="text-xs text-slate-400 mt-1">A medida que registres facturas periódicas (AWS, Google, luz, software, etc.), la app comparará los importes mes a mes automáticamente.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {subscriptionAlerts.map((sub) => {
              const isHike = sub.es_subida;
              const isDrop = sub.es_bajada;

              return (
                <div
                  key={sub.emisor_cif}
                  className={`p-4 rounded-xl border flex flex-col justify-between gap-3 transition-all ${
                    isHike
                      ? 'bg-rose-50/50 border-rose-200 hover:border-rose-300'
                      : isDrop
                      ? 'bg-emerald-50/50 border-emerald-200 hover:border-emerald-300'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-sm text-slate-900 truncate" title={sub.emisor_nombre}>
                          {sub.emisor_nombre}
                        </h4>
                        <div className="text-[11px] text-slate-500">{sub.categoria}</div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-black shrink-0 ${
                          isHike
                            ? 'bg-rose-100 text-rose-800 border border-rose-300'
                            : isDrop
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isHike ? `▲ +${sub.diferencia_pct}%` : isDrop ? `▼ ${sub.diferencia_pct}%` : 'Estable 0%'}
                      </span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-200/60 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase block">Anterior ({sub.anterior_fecha})</span>
                        <span className="font-bold text-slate-700 font-mono text-sm">{sub.anterior_total.toFixed(2)} €</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 uppercase block">Última ({sub.ultima_fecha})</span>
                        <span className={`font-black font-mono text-sm ${isHike ? 'text-rose-700' : isDrop ? 'text-emerald-700' : 'text-slate-800'}`}>
                          {sub.ultimo_total.toFixed(2)} €
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] font-medium pt-2 border-t border-slate-200/40 flex items-center justify-between">
                    <span className="text-slate-500">{sub.num_facturas_historicas} facturas registradas</span>
                    <span className={isHike ? 'text-rose-700 font-bold' : isDrop ? 'text-emerald-700 font-bold' : 'text-slate-600'}>
                      {isHike ? `+${sub.diferencia_eur.toFixed(2)} € de incremento` : isDrop ? `${sub.diferencia_eur.toFixed(2)} € de ahorro` : 'Sin variación'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* OPTION 4: COMPARATIVA INTERANUAL (YEAR OVER YEAR - YoY) */}
      {yoy && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Comparativa Interanual YoY ({yoy.ano_actual} vs {yoy.ano_anterior})
                </h3>
                <p className="text-xs text-slate-500">
                  Evolución del negocio, crecimiento de ingresos y variación de costes respecto al ejercicio anterior.
                </p>
              </div>
            </div>

            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              Ejercicio Completo YoY
            </span>
          </div>

          {/* 3 Metric Cards YoY */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            
            {/* Ingresos YoY */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-600">Ingresos Totales (Base)</span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    yoy.ingresos_diff_pct >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {yoy.ingresos_diff_pct >= 0 ? `+${yoy.ingresos_diff_pct}%` : `${yoy.ingresos_diff_pct}%`}
                </span>
              </div>
              <div className="text-2xl font-black text-slate-900 mt-2 font-mono">
                {yoy.ingresos_actual.toFixed(2)} €
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Frente a {yoy.ingresos_anterior.toFixed(2)} € en {yoy.ano_anterior}
              </div>
            </div>

            {/* Gastos YoY */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-600">Gastos Totales (Base)</span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    yoy.gastos_diff_pct <= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {yoy.gastos_diff_pct >= 0 ? `+${yoy.gastos_diff_pct}%` : `${yoy.gastos_diff_pct}%`}
                </span>
              </div>
              <div className="text-2xl font-black text-slate-900 mt-2 font-mono">
                {yoy.gastos_actual.toFixed(2)} €
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Frente a {yoy.gastos_anterior.toFixed(2)} € en {yoy.ano_anterior}
              </div>
            </div>

            {/* Rendimiento Neto YoY */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-600">Beneficio Neto</span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    yoy.neto_diff_pct >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {yoy.neto_diff_pct >= 0 ? `+${yoy.neto_diff_pct}%` : `${yoy.neto_diff_pct}%`}
                </span>
              </div>
              <div className={`text-2xl font-black mt-2 font-mono ${yoy.neto_actual >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {yoy.neto_actual.toFixed(2)} €
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Frente a {yoy.neto_anterior.toFixed(2)} € en {yoy.ano_anterior}
              </div>
            </div>

          </div>

          {/* Quarterly Comparison Table */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Evolución por Trimestres (T1 a T4)</h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="p-3">Trimestre</th>
                    <th className="p-3 text-right">Ingresos {yoy.ano_actual}</th>
                    <th className="p-3 text-right">Ingresos {yoy.ano_anterior}</th>
                    <th className="p-3 text-right">Gastos {yoy.ano_actual}</th>
                    <th className="p-3 text-right">Gastos {yoy.ano_anterior}</th>
                    <th className="p-3 text-right">Neto {yoy.ano_actual}</th>
                    <th className="p-3 text-right">Neto {yoy.ano_anterior}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {yoy.trimestres.map((t) => (
                    <tr key={t.trimestre} className="hover:bg-slate-50/60">
                      <td className="p-3 font-bold text-slate-900">{t.trimestre}T</td>
                      <td className="p-3 text-right font-mono font-semibold text-slate-800">{t.ingresos_actual.toFixed(2)} €</td>
                      <td className="p-3 text-right font-mono text-slate-400">{t.ingresos_anterior.toFixed(2)} €</td>
                      <td className="p-3 text-right font-mono font-semibold text-rose-700">{t.gastos_actual.toFixed(2)} €</td>
                      <td className="p-3 text-right font-mono text-slate-400">{t.gastos_anterior.toFixed(2)} €</td>
                      <td className={`p-3 text-right font-mono font-bold ${t.neto_actual >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {t.neto_actual.toFixed(2)} €
                      </td>
                      <td className="p-3 text-right font-mono text-slate-400">{t.neto_anterior.toFixed(2)} €</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Category Comparison Table */}
          {yoy.categorias.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Variación de Gastos por Categoría</h4>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="p-3">Categoría de Gasto</th>
                      <th className="p-3 text-right">Gasto {yoy.ano_actual}</th>
                      <th className="p-3 text-right">Gasto {yoy.ano_anterior}</th>
                      <th className="p-3 text-right">Variación %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {yoy.categorias.map((c) => (
                      <tr key={c.categoria} className="hover:bg-slate-50/60">
                        <td className="p-3 font-semibold text-slate-900">{c.categoria}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-800">{c.total_actual.toFixed(2)} €</td>
                        <td className="p-3 text-right font-mono text-slate-400">{c.total_anterior.toFixed(2)} €</td>
                        <td className="p-3 text-right">
                          <span
                            className={`font-mono font-bold px-2 py-0.5 rounded text-[11px] ${
                              c.diff_pct > 0
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : c.diff_pct < 0
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'text-slate-500'
                            }`}
                          >
                            {c.diff_pct > 0 ? `+${c.diff_pct}%` : `${c.diff_pct}%`}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  );
}
