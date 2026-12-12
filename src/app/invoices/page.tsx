'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  FileText, 
  Search, 
  Filter, 
  Download, 
  Eye, 
  PlusCircle, 
  Trash2, 
  Calendar, 
  Receipt,
  CheckCircle2,
  Clock,
  ArrowUpDown,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Send,
  X,
  CheckCheck,
  Printer
} from 'lucide-react';
import { Invoice, InvoiceType, QuarterStats, BusinessSettings } from '@/lib/types';
import InvoiceDetailModal from '@/components/InvoiceDetailModal';
import DirectEmailModal from '@/components/DirectEmailModal';

export default function InvoicesPage() {
  const currentYear = new Date().getFullYear();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [stats, setStats] = useState<QuarterStats | null>(null);
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedType, setSelectedType] = useState<string>('todas');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<number>(0);
  const [paymentStatus, setPaymentStatus] = useState<string>('todos');
  const [selectedInformada, setSelectedInformada] = useState<string>('todas');
  const [selectedImpresa, setSelectedImpresa] = useState<string>('todas');
  const [selectedDeducibilidad, setSelectedDeducibilidad] = useState<string>('todas');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [printing, setPrinting] = useState<boolean>(false);
  const [pendingPrintConfirm, setPendingPrintConfirm] = useState<{ ids: number[]; count: number; skipped: number } | null>(null);

  // Opción 5: Full-Text Deep Search in OCR & Products
  const [isDeepOcr, setIsDeepOcr] = useState<boolean>(false);
  const [ocrMatchMap, setOcrMatchMap] = useState<Record<number, { matchedIn: string; snippet: string }>>({});

  // Selection State (Manual Selection of Invoices)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Modal State
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Global Keyboard Shortcuts (N = Nueva Factura, / = Buscar, Escape = Cerrar Modales)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement;

      if (e.key === 'Escape') {
        if (isModalOpen) setIsModalOpen(false);
        if (isEmailModalOpen) setIsEmailModalOpen(false);
        return;
      }

      if (!isInput) {
        if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        } else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          router.push('/upload');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, isEmailModalOpen, router]);

  // Read initial ?impresa= and ?tipo= filters from URL (e.g., from Dashboard badge)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const imp = sp.get('impresa');
      if (imp === '0' || imp === '1') {
        setSelectedImpresa(imp);
      }
      const tp = sp.get('tipo');
      if (tp === 'recibida' || tp === 'emitida') {
        setSelectedType(tp);
      }
    }
  }, []);

  // Fetch Settings
  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.settings) setBusinessSettings(data.settings);
      })
      .catch((err) => console.error('Error fetching settings:', err));
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (isDeepOcr && searchQuery.trim()) {
        const res = await fetch(`/api/search/fulltext?q=${encodeURIComponent(searchQuery.trim())}`);
        const data = await res.json();
        if (data.success) {
          const matchMap: Record<number, { matchedIn: string; snippet: string }> = {};
          let resultsList: Invoice[] = [];
          for (const item of data.results) {
            resultsList.push(item.invoice);
            matchMap[item.invoice.id] = {
              matchedIn: item.matchedIn,
              snippet: item.snippet,
            };
          }
          if (selectedType !== 'todas') {
            resultsList = resultsList.filter(inv => inv.tipo === selectedType);
          }
          if (selectedQuarter > 0) {
            resultsList = resultsList.filter(inv => inv.trimestre === selectedQuarter);
          }
          if (selectedImpresa === '1') {
            resultsList = resultsList.filter(inv => inv.impresa === 1);
          } else if (selectedImpresa === '0') {
            resultsList = resultsList.filter(inv => !inv.impresa);
          }
          setInvoices(resultsList);
          setOcrMatchMap(matchMap);
        }
      } else {
        setOcrMatchMap({});
        const params = new URLSearchParams();
        if (selectedType !== 'todas') params.append('tipo', selectedType);
        if (selectedYear) params.append('ano', String(selectedYear));
        if (selectedQuarter > 0) params.append('trimestre', String(selectedQuarter));
        if (paymentStatus !== 'todos') params.append('estado_pago', paymentStatus);
        if (selectedInformada !== 'todas') params.append('informada', selectedInformada);
        if (selectedImpresa !== 'todas') params.append('impresa', selectedImpresa);
        if (selectedDeducibilidad !== 'todas') params.append('deducibilidad', selectedDeducibilidad);
        if (searchQuery.trim()) params.append('search', searchQuery.trim());

        const res = await fetch(`/api/invoices?${params.toString()}`);
        const data = await res.json();
        if (data.success) {
          setInvoices(data.invoices || []);
          setStats(data.stats || null);
        }
      }
    } catch (err) {
      console.error('Error fetching invoices:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchData();
    }, 200);
    return () => clearTimeout(timer);
  }, [selectedType, selectedYear, selectedQuarter, paymentStatus, selectedInformada, selectedImpresa, selectedDeducibilidad, searchQuery, isDeepOcr]);

  // Selection handlers
  const toggleSelectInvoice = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (invoices.length === 0) return;
    const allVisibleSelected = invoices.every((inv) => selectedIds.has(inv.id));
    if (allVisibleSelected) {
      // Unselect all visible
      setSelectedIds((prev) => {
        const next = new Set(prev);
        invoices.forEach((inv) => next.delete(inv.id));
        return next;
      });
    } else {
      // Select all visible
      setSelectedIds((prev) => {
        const next = new Set(prev);
        invoices.forEach((inv) => next.add(inv.id));
        return next;
      });
    }
  };

  const selectPendingOnly = () => {
    const pendingInvoices = invoices.filter((inv) => !inv.informada_asesoria);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pendingInvoices.forEach((inv) => next.add(inv.id));
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleToggleInformada = async (e: React.MouseEvent, inv: Invoice) => {
    e.stopPropagation();
    const newStatus = !inv.informada_asesoria;
    try {
      const res = await fetch('/api/invoices/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [inv.id], informada: newStatus }),
      });
      const data = await res.json();
      if (data.success) {
        setInvoices((prev) =>
          prev.map((item) =>
            item.id === inv.id
              ? {
                  ...item,
                  informada_asesoria: newStatus ? 1 : 0,
                  fecha_informada: newStatus ? new Date().toISOString().split('T')[0] : undefined,
                }
              : item
          )
        );
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleTogglePrinted = async (e: React.MouseEvent, inv: Invoice) => {
    e.stopPropagation();
    const newStatus = !inv.impresa;
    try {
      const res = await fetch('/api/invoices/batch-print-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [inv.id], impresa: newStatus }),
      });
      const data = await res.json();
      if (data.success) {
        const today = new Date().toISOString().split('T')[0];
        setInvoices((prev) =>
          prev.map((item) =>
            item.id === inv.id
              ? { ...item, impresa: newStatus ? 1 : 0, fecha_impresa: newStatus ? today : null }
              : item
          )
        );
        if (inv.tipo === 'recibida') {
          setStats((prev) =>
            prev
              ? {
                  ...prev,
                  num_impresas: Math.max(0, (prev.num_impresas || 0) + (newStatus ? 1 : -1)),
                  num_pendientes_imprimir: Math.max(0, (prev.num_pendientes_imprimir || 0) + (newStatus ? -1 : 1)),
                }
              : prev
          );
        }
      }
    } catch (err) {
      console.error('Error toggling print status:', err);
    }
  };

  const handleBatchMarkPrinted = async (ids: number[], impresa: boolean) => {
    if (!ids || ids.length === 0) return;
    try {
      const res = await fetch('/api/invoices/batch-print-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, impresa }),
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage({ type: 'success', text: data.message });
        setPendingPrintConfirm(null);
        fetchData();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Error al marcar como impresas.' });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'Error de conexión al actualizar estado de impresión.' });
    }
  };

  const handlePrintBatch = async (opts: { ids?: number[]; soloPendientes?: boolean }) => {
    setPrinting(true);
    setActionMessage(null);
    try {
      const params = new URLSearchParams();
      if (opts.ids && opts.ids.length > 0) {
        params.append('ids', opts.ids.join(','));
      } else {
        params.append('ano', String(selectedYear));
        if (selectedQuarter > 0) params.append('trimestre', String(selectedQuarter));
        if (selectedType !== 'todas') params.append('tipo', selectedType);
        if (opts.soloPendientes) {
          params.append('solo_pendientes', '1');
          if (selectedType === 'todas') params.append('tipo', 'recibida');
        }
      }
      params.append('orden', 'tipo');

      const res = await fetch(`/api/export/print-pdf?${params.toString()}`);
      if (!res.ok) {
        let errText = 'No se pudo generar el PDF de impresión.';
        try {
          const errData = await res.json();
          if (errData.error) errText = errData.error;
        } catch {
          // ignore
        }
        setActionMessage({ type: 'error', text: errText });
        return;
      }

      const includedIdsHeader = res.headers.get('X-Included-Invoice-Ids') || '';
      const includedIds = includedIdsHeader
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      const skipped = parseInt(res.headers.get('X-Skipped-Count') || '0', 10) || 0;

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      if (includedIds.length > 0) {
        setPendingPrintConfirm({ ids: includedIds, count: includedIds.length, skipped });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'Error al generar el PDF unificado de impresión.' });
    } finally {
      setPrinting(false);
    }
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

  const handleInvoiceUpdated = (updated: Invoice) => {
    setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
    fetchData();
  };

  const handleInvoiceDeleted = (id: number) => {
    setInvoices((prev) => prev.filter((inv) => inv.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    fetchData();
  };

  // Selected invoices calculations
  const selectedInvoices = invoices.filter((inv) => selectedIds.has(inv.id));
  const selectedPendientes = selectedInvoices.filter((inv) => !inv.informada_asesoria);
  const selectedEnviadas = selectedInvoices.filter((inv) => inv.informada_asesoria === 1);
  const selectedTotalBase = selectedInvoices.reduce((sum, i) => sum + (Number(i.base_imponible) || 0), 0);
  const selectedTotalIva = selectedInvoices.reduce((sum, i) => sum + (Number(i.cuota_iva) || 0), 0);
  const selectedTotal = selectedInvoices.reduce((sum, i) => sum + (Number(i.total) || 0), 0);

  const pendingVisibleCount = invoices.filter((inv) => !inv.informada_asesoria).length;
  const pendingPrintVisibleCount = invoices.filter((inv) => inv.tipo === 'recibida' && !inv.impresa).length;
  const allVisibleSelected = invoices.length > 0 && invoices.every((inv) => selectedIds.has(inv.id));
  const someVisibleSelected = invoices.some((inv) => selectedIds.has(inv.id)) && !allVisibleSelected;

  return (
    <div className="space-y-6 pb-20">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
            <FileText className="w-7 h-7 text-sky-600" />
            <span>Registro de Facturas</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Explora, busca y audita todas las facturas. Selecciona manualmente las facturas que deseas enviar a tu asesoría.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            disabled={printing || pendingPrintVisibleCount === 0}
            onClick={() => handlePrintBatch({ soloPendientes: true })}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold shadow-sm active:scale-95 transition-all ${
              pendingPrintVisibleCount > 0
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/25 cursor-pointer'
                : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
            }`}
            title="Fusiona todas las facturas recibidas sin imprimir del periodo en un único PDF listo para imprimir"
          >
            <Printer className="w-4 h-4" />
            <span>
              {printing
                ? 'Generando PDF...'
                : pendingPrintVisibleCount > 0
                  ? `Imprimir recibidas (${pendingPrintVisibleCount})`
                  : 'Recibidas impresas'}
            </span>
          </button>

          <Link
            href="/upload"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm shadow-sky-600/30 active:scale-95 transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Subir Factura</span>
          </Link>
        </div>
      </div>

      {/* Post-Print Confirmation Bar */}
      {pendingPrintConfirm && (
        <div className="p-4 rounded-2xl bg-slate-900 text-white border border-slate-700 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-center gap-3 text-sm">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-white">
                PDF único abierto con {pendingPrintConfirm.count} factura(s) listo para imprimir
              </p>
              <p className="text-xs text-slate-300">
                ¿Quieres marcarlas ahora como impresas para llevar el control?
                {pendingPrintConfirm.skipped > 0 && ` (${pendingPrintConfirm.skipped} con aviso de formato/adjunto)`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleBatchMarkPrinted(pendingPrintConfirm.ids, true)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-all cursor-pointer"
            >
              Marcar como impresas
            </button>
            <button
              type="button"
              onClick={() => setPendingPrintConfirm(null)}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700 transition-all cursor-pointer"
            >
              Ahora no
            </button>
          </div>
        </div>
      )}

      {/* Action Notification Toast */}
      {actionMessage && (
        <div className={`p-4 rounded-2xl flex items-center justify-between shadow-sm animate-in fade-in duration-200 ${
          actionMessage.type === 'success' ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' : 'bg-rose-50 text-rose-900 border border-rose-200'
        }`}>
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            {actionMessage.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <ShieldAlert className="w-5 h-5 text-rose-600" />}
            <span>{actionMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        
        {/* Row 1: Type Tabs & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          
          {/* Tabs: Todas, Recibidas, Emitidas */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            {[
              { id: 'todas', label: 'Todas las Facturas' },
              { id: 'recibida', label: 'Recibidas (Gastos)' },
              { id: 'emitida', label: 'Emitidas (Ingresos)' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSelectedType(tab.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                  selectedType === tab.id
                    ? 'bg-white text-sky-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search Box with Deep OCR Search Toggle */}
          <div className="relative flex-1 max-w-lg flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder={isDeepOcr ? "⚡ Buscar cualquier texto o línea en PDFs... (Atajo: /)" : "Buscar por proveedor, CIF, concepto... (Atajo: /)"}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full pl-9 pr-28 py-2 text-xs rounded-xl border bg-slate-50 focus:bg-white focus:outline-none transition-all ${
                isDeepOcr ? 'border-sky-400 ring-2 ring-sky-100 bg-sky-50/40 text-sky-950 font-medium' : 'border-slate-200 focus:ring-2 focus:ring-sky-500'
              }`}
            />
            <button
              type="button"
              onClick={() => setIsDeepOcr(!isDeepOcr)}
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 ${
                isDeepOcr
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-slate-200/70 text-slate-600 hover:bg-slate-300'
              }`}
              title="Activar búsqueda profunda dentro del texto OCR de los PDFs escaneados"
            >
              <Sparkles className="w-3 h-3" />
              <span>{isDeepOcr ? 'OCR ON' : 'Buscar OCR'}</span>
            </button>
          </div>

        </div>

        {/* Row 2: Secondary Dropdowns (Quarter, Year, Payment Status) */}
        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100 text-xs">
          
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Trimestre:</span>
            <select
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value={0}>Todo el Año</option>
              <option value={1}>1T (Ene - Mar)</option>
              <option value={2}>2T (Abr - Jun)</option>
              <option value={3}>3T (Jul - Sep)</option>
              <option value={4}>4T (Oct - Dic)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Ejercicio:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Estado de Pago:</span>
            <select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="todos">Todos los pagos</option>
              <option value="pagada">Pagadas</option>
              <option value="pendiente">Pendientes de Pago</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Asesoría:</span>
            <select
              value={selectedInformada}
              onChange={(e) => setSelectedInformada(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="todas">Todas</option>
              <option value="0">🟡 Pendientes de enviar</option>
              <option value="1">🟢 Ya informadas</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Impresión:</span>
            <select
              value={selectedImpresa}
              onChange={(e) => setSelectedImpresa(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="todas">Todas</option>
              <option value="0">Sin imprimir</option>
              <option value="1">Impresas</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Semáforo Fiscal:</span>
            <select
              value={selectedDeducibilidad}
              onChange={(e) => setSelectedDeducibilidad(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="todas">Todos los estados</option>
              <option value="total">🟢 Deducibles 100%</option>
              <option value="ticket_simplificado">🟡 Tickets (IVA No Deducible)</option>
              <option value="parcial">🟠 Parcial</option>
            </select>
          </div>

          {/* Quick selection helpers */}
          <div className="ml-auto flex items-center gap-2">
            {pendingVisibleCount > 0 && (
              <button
                type="button"
                onClick={selectPendingOnly}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/80 transition-colors flex items-center gap-1.5 cursor-pointer"
                title="Seleccionar únicamente las facturas pendientes de enviar"
              >
                <Clock className="w-3 h-3 text-amber-600" />
                <span>Seleccionar {pendingVisibleCount} pendientes</span>
              </button>
            )}

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Deseleccionar ({selectedIds.size})
              </button>
            )}

            <div className="text-slate-400 font-medium pl-1">
              {invoices.length} facturas
            </div>
          </div>

        </div>

      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400">
            <div className="w-8 h-8 border-2 border-sky-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm">Filtrando facturas...</p>
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Receipt className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <h4 className="text-sm font-bold text-slate-700">No se encontraron facturas con los filtros seleccionados</h4>
            <p className="text-xs text-slate-400 mt-1">
              Prueba a cambiar el trimestre o el término de búsqueda.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-2.5 px-2 w-8 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                      title={allVisibleSelected ? "Deseleccionar todas las facturas visibles" : "Seleccionar todas las facturas visibles"}
                    />
                  </th>
                  <th className="py-2.5 px-3 w-36">Factura</th>
                  <th className="py-2.5 px-3 w-48">Contraparte</th>
                  <th className="py-2.5 px-3">Concepto / Productos</th>
                  <th className="py-2.5 px-3 text-right w-28">Importe</th>
                  <th className="py-2.5 px-2 text-center w-20">Fiscal</th>
                  <th className="py-2.5 px-2 text-center w-24">Pago</th>
                  <th className="py-2.5 px-2 text-center w-24">Asesoría</th>
                  <th className="py-2.5 px-2 text-center w-24">Impresión</th>
                  <th className="py-2.5 px-2 text-center w-12">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => {
                  const isEmitida = inv.tipo === 'emitida';
                  const isSelected = selectedIds.has(inv.id);
                  const isInformada = Boolean(inv.informada_asesoria);
                  const fileUrl = inv.archivo_ruta ? `/api/files/${inv.archivo_ruta.replace(/^\//, '')}` : null;
                  const displayConcepto = inv.concepto
                    ? inv.concepto
                        .split(',')
                        .map((s) => s.trim())
                        .filter((s) => s.length > 0 && !/scrap\s*aevae/i.test(s) && !/\baevae\b/i.test(s))
                        .join(', ') || inv.concepto
                    : '-';

                  return (
                    <React.Fragment key={inv.id}>
                      <tr
                        onClick={() => {
                          setSelectedInvoice(inv);
                          setIsModalOpen(true);
                        }}
                        className={`cursor-pointer transition-colors group ${
                          isSelected 
                            ? 'bg-sky-50/80 border-l-4 border-l-sky-600' 
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {/* Checkbox column */}
                        <td className="py-2.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectInvoice(inv.id)}
                            className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                            title={`Seleccionar factura ${inv.numero_factura}`}
                          />
                        </td>

                        {/* Factura: Tipo badge + Nº Factura + Fecha */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                              isEmitida 
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                                : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                            }`}>
                              {isEmitida ? 'Emitida' : 'Recibida'}
                            </span>
                            <span 
                              className="font-semibold text-slate-800 text-xs truncate max-w-[95px] inline-block align-bottom" 
                              title={inv.numero_factura}
                            >
                              {inv.numero_factura}
                            </span>
                          </div>
                          <div className="text-slate-500 font-mono text-[11px]">
                            {inv.fecha}
                          </div>
                        </td>

                        {/* Contraparte: Nombre + CIF + Categoría */}
                        <td className="py-2.5 px-3 max-w-[180px]">
                          <div className="font-semibold text-slate-800 text-xs truncate" title={isEmitida ? inv.receptor_nombre : inv.emisor_nombre}>
                            {isEmitida ? (inv.receptor_nombre || 'Cliente') : inv.emisor_nombre}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono truncate" title={`${isEmitida ? (inv.receptor_cif || '-') : inv.emisor_cif} · ${inv.categoria}`}>
                            <span>{isEmitida ? (inv.receptor_cif || '-') : inv.emisor_cif}</span>
                            <span className="mx-1 text-slate-300">·</span>
                            <span className="text-slate-500">{inv.categoria}</span>
                          </div>
                        </td>

                        {/* Concepto / Productos (con soporte multi-línea legible y hover tooltip completo) */}
                        <td className="py-2.5 px-3 min-w-[150px] max-w-[260px]">
                          <div className="text-xs text-slate-700 font-medium line-clamp-2 leading-snug break-words" title={displayConcepto}>
                            {displayConcepto}
                          </div>
                        </td>

                        {/* Total con desglose compacto de Base */}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="font-extrabold text-slate-900 font-mono text-xs">
                            {inv.total.toFixed(2)} €
                          </div>
                          <div 
                            className="text-[10px] text-slate-400 font-mono" 
                            title={`Base: ${inv.base_imponible.toFixed(2)} € · IVA ${inv.tipo_iva < 0 ? 'Múltiple' : `${inv.tipo_iva}%`}: ${inv.cuota_iva.toFixed(2)} €${inv.cuota_irpf > 0 ? ` · IRPF -${inv.cuota_irpf.toFixed(2)} €` : ''}`}
                          >
                            Base: {inv.base_imponible.toFixed(2)} €
                          </div>
                        </td>

                        {/* Semáforo Fiscal */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          <span 
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              inv.deducibilidad === 'ticket_simplificado'
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : inv.deducibilidad === 'parcial'
                                ? 'bg-orange-100 text-orange-800 border border-orange-200'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            }`}
                            title={inv.motivo_deducibilidad || (inv.deducibilidad === 'ticket_simplificado' ? 'Ticket simplificado (IVA no deducible en Modelo 303)' : 'Factura 100% deducible')}
                          >
                            {inv.deducibilidad === 'ticket_simplificado' ? '🟡 Ticket' : inv.deducibilidad === 'parcial' ? '🟠 Parcial' : '🟢 100%'}
                          </span>
                        </td>

                        {/* Estado de Pago interactivo */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => handleTogglePayment(e, inv)}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-bold transition-all border shadow-xs cursor-pointer ${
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

                        {/* Asesoría interactivo */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => handleToggleInformada(e, inv)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all border shadow-xs cursor-pointer ${
                              isInformada
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100'
                            }`}
                            title={
                              isInformada
                                ? `Informada el ${inv.fecha_informada || 'anteriormente'}. Clic para cambiar a pendiente.`
                                : 'Pendiente de enviar. Clic para marcar como ya enviada.'
                            }
                          >
                            {isInformada ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Enviada</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>Pendiente</span>
                              </>
                            )}
                          </button>
                        </td>

                        {/* Impresión interactivo */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {isEmitida && inv.impresa !== 1 ? (
                            <button
                              type="button"
                              onClick={(e) => handleTogglePrinted(e, inv)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
                              title="Las emitidas normalmente no se imprimen. Clic si quieres marcarla como impresa igualmente."
                            >
                              <span>Opcional</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => handleTogglePrinted(e, inv)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all border shadow-xs cursor-pointer ${
                                inv.impresa === 1
                                  ? 'bg-teal-50 text-teal-900 border-teal-300 hover:bg-teal-100'
                                  : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                              }`}
                              title={
                                inv.impresa === 1
                                  ? `Impresa el ${inv.fecha_impresa || 'anteriormente'}. Clic para desmarcar.`
                                  : 'Pendiente de imprimir. Clic para marcar como impresa.'
                              }
                            >
                              <Printer className={`w-3 h-3 ${inv.impresa === 1 ? 'text-teal-600' : 'text-slate-400'}`} />
                              <span>{inv.impresa === 1 ? 'Impresa' : 'Sin impr.'}</span>
                            </button>
                          )}
                        </td>

                        {/* Archivo PDF */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {fileUrl ? (
                            <a
                              href={fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 transition-colors inline-block"
                              title="Ver documento adjunto (PDF)"
                            >
                              <FileText className="w-4 h-4" />
                            </a>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      </tr>

                      {isDeepOcr && ocrMatchMap[inv.id] && (
                        <tr
                          onClick={() => {
                            setSelectedInvoice(inv);
                            setIsModalOpen(true);
                          }}
                          className="bg-sky-50/70 border-b border-sky-100 hover:bg-sky-100/60 cursor-pointer transition-colors"
                        >
                          <td colSpan={10} className="py-2 px-4 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[10px] uppercase px-2 py-0.5 rounded bg-sky-200 text-sky-900 flex items-center gap-1 shrink-0">
                                <Sparkles className="w-3 h-3 text-sky-700" />
                                {ocrMatchMap[inv.id].matchedIn === 'ocr_raw' && 'En texto escaneado del PDF'}
                                {ocrMatchMap[inv.id].matchedIn === 'items' && 'En línea de producto/artículo'}
                                {ocrMatchMap[inv.id].matchedIn === 'concepto' && 'En concepto'}
                                {ocrMatchMap[inv.id].matchedIn === 'emisor' && 'En proveedor'}
                                {ocrMatchMap[inv.id].matchedIn === 'numero' && 'En nº de factura'}
                              </span>
                              <span className="text-slate-700 font-mono text-[11px] truncate">
                                {ocrMatchMap[inv.id].snippet}
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Floating Action Toolbar for Selected Invoices */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md text-white px-5 sm:px-7 py-3 rounded-2xl shadow-2xl border border-slate-700/80 flex flex-wrap items-center justify-between gap-4 max-w-4xl w-[94%] animate-in slide-in-from-bottom-5 duration-200">
          
          {/* Left: Info & Badges */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs font-semibold text-slate-200">
              <strong className="text-white text-sm font-black">{selectedIds.size}</strong> facturas seleccionadas:
            </div>

            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                <Clock className="w-3 h-3 text-amber-400" />
                <span>{selectedPendientes.length} pendientes</span>
              </span>
              {selectedEnviadas.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>{selectedEnviadas.length} ya enviadas</span>
                </span>
              )}
            </div>

            <div className="hidden lg:flex items-center gap-2 pl-2 border-l border-slate-700 text-xs font-mono text-slate-300">
              <span>Base: <strong>{selectedTotalBase.toFixed(2)} €</strong></span>
              <span>•</span>
              <span>IVA: <strong>{selectedTotalIva.toFixed(2)} €</strong></span>
              <span>•</span>
              <span className="text-white font-bold">Total: {selectedTotal.toFixed(2)} €</span>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2.5 ml-auto">
            {/* Print Merged PDF */}
            <button
              type="button"
              disabled={printing}
              onClick={() => handlePrintBatch({ ids: Array.from(selectedIds) })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-500 text-white shadow-sm transition-all cursor-pointer disabled:opacity-50"
              title="Generar un único PDF con las facturas seleccionadas para imprimir de una vez"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{printing ? 'Generando...' : `Imprimir PDF (${selectedIds.size})`}</span>
              <span className="sm:hidden">PDF ({selectedIds.size})</span>
            </button>

            {/* Download ZIP */}
            <a
              href={`/api/export/zip?ids=${Array.from(selectedIds).join(',')}`}
              download
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 hover:text-white transition-all cursor-pointer"
              title="Descargar paquete ZIP con Excel, ContaSOL y PDFs de las facturas seleccionadas"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Descargar ZIP ({selectedIds.size})</span>
              <span className="sm:hidden">ZIP ({selectedIds.size})</span>
            </a>

            {/* Direct Email Modal Trigger */}
            <button
              type="button"
              onClick={() => setIsEmailModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md shadow-emerald-500/25 active:scale-95 transition-all cursor-pointer"
              title="Enviar por email paquete de facturas seleccionadas directamente a la asesoría"
            >
              <Send className="w-3.5 h-3.5 text-slate-950" />
              <span>Enviar a Asesoría</span>
            </button>

            {/* Deselect button */}
            <button
              type="button"
              onClick={clearSelection}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer text-xs"
              title="Deseleccionar todas"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

        </div>
      )}

      {/* Invoice Detail & Edit Modal */}
      <InvoiceDetailModal
        invoice={selectedInvoice}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onUpdate={handleInvoiceUpdated}
        onDelete={handleInvoiceDeleted}
      />

      {/* Direct Email Modal for Selected Invoices */}
      <DirectEmailModal
        isOpen={isEmailModalOpen}
        onClose={() => setIsEmailModalOpen(false)}
        settings={businessSettings}
        invoices={selectedInvoices}
        onSuccess={(result) => {
          setActionMessage({
            type: 'success',
            text: `¡${selectedIds.size} facturas enviadas con éxito a ${result.to}! Se han marcado automáticamente como ya informadas.`,
          });
          const today = new Date().toISOString().split('T')[0];
          setInvoices((prev) =>
            prev.map((item) =>
              selectedIds.has(item.id)
                ? {
                    ...item,
                    informada_asesoria: 1,
                    fecha_informada: today,
                  }
                : item
            )
          );
          clearSelection();
          setTimeout(() => setActionMessage(null), 8000);
        }}
      />

    </div>
  );
}
