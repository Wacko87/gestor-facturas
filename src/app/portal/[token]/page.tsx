'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { 
  ShieldCheck, 
  Lock, 
  KeyRound, 
  Download, 
  FileSpreadsheet, 
  Archive, 
  Building2, 
  Calendar, 
  Receipt, 
  Eye, 
  ExternalLink, 
  AlertTriangle, 
  CheckCircle2, 
  Search,
  Filter,
  X
} from 'lucide-react';
import { Invoice, QuarterStats } from '@/lib/types';

export default function GestorPortalPage() {
  const params = useParams();
  const token = params?.token as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requiresPin, setRequiresPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [activePin, setActivePin] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [submittingPin, setSubmittingPin] = useState(false);

  // Portal Data
  const [tokenInfo, setTokenInfo] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [stats, setStats] = useState<QuarterStats | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  // Local Filter & Search
  const [filterType, setFilterType] = useState<string>('todas');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // PDF Preview Modal
  const [previewFile, setPreviewFile] = useState<{ url: string; title: string; isPdf: boolean } | null>(null);

  const fetchPortalData = async (pin?: string) => {
    setLoading(true);
    setError(null);
    setPinError(null);
    try {
      const url = new URL(`/api/portal/${token}`, window.location.origin);
      if (pin) url.searchParams.set('pin', pin);

      const res = await fetch(url.toString(), {
        headers: pin ? { 'x-portal-pin': pin } : {},
      });
      const data = await res.json();

      if (!res.ok && !data.requiresPin) {
        throw new Error(data.error || 'No se pudo acceder al portal');
      }

      if (data.requiresPin) {
        setRequiresPin(true);
        if (pin) {
          setPinError(data.message || 'Código PIN incorrecto');
        }
        return;
      }

      setRequiresPin(false);
      if (pin) {
        setActivePin(pin);
      }
      setTokenInfo(data.tokenInfo);
      setSettings(data.settings);
      setStats(data.stats);
      setInvoices(data.invoices || []);
    } catch (err: any) {
      setError(err.message || 'Error de conexión');
    } finally {
      setLoading(false);
      setSubmittingPin(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchPortalData();
    }
  }, [token]);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) {
      setPinError('Introduce el código PIN');
      return;
    }
    setSubmittingPin(true);
    fetchPortalData(pinInput.trim());
  };

  // Filtered invoices
  const filteredInvoices = invoices.filter((inv) => {
    if (filterType !== 'todas' && inv.tipo !== filterType) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = (inv.emisor_nombre || '').toLowerCase().includes(q) || (inv.receptor_nombre || '').toLowerCase().includes(q);
      const matchCif = (inv.emisor_cif || '').toLowerCase().includes(q) || (inv.receptor_cif || '').toLowerCase().includes(q);
      const matchConcepto = (inv.concepto || '').toLowerCase().includes(q);
      const matchNumero = (inv.numero_factura || '').toLowerCase().includes(q);
      return matchName || matchCif || matchConcepto || matchNumero;
    }
    return true;
  });

  if (loading && !requiresPin) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-10 h-10 border-3 border-sky-600 border-t-transparent rounded-full animate-spin mb-4" />
        <h3 className="text-base font-bold text-slate-800">Verificando credenciales de acceso seguro...</h3>
        <p className="text-xs text-slate-500 mt-1">Cargando libro de facturas y justificantes</p>
      </div>
    );
  }

  // Error State (Invalid token, expired, revoked)
  if (error) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-8 shadow-xl text-center">
          <div className="w-14 h-14 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-red-100">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Acceso Denegado o Caducado</h2>
          <p className="text-sm text-slate-600 mt-2 mb-6">{error}</p>
          <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-500 border border-slate-200">
            Ponte en contacto con el titular del negocio para que genere un nuevo enlace mágico de acceso para la gestoría.
          </div>
        </div>
      </div>
    );
  }

  // PIN Required View
  if (requiresPin) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 shadow-xl">
          <div className="w-12 h-12 bg-sky-50 text-sky-600 rounded-xl flex items-center justify-center mx-auto mb-4 border border-sky-100">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-black text-slate-900 text-center">Acceso Protegido por PIN</h2>
          <p className="text-xs text-slate-500 text-center mt-1 mb-6">
            El titular ha establecido un código de seguridad para acceder a los datos fiscales de este ejercicio.
          </p>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 text-center">
                Código PIN de Seguridad
              </label>
              <div className="relative">
                <KeyRound className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  autoFocus
                  maxLength={10}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Introduce el PIN proporcionado"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 text-center font-mono tracking-widest text-lg font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                />
              </div>
              {pinError && (
                <p className="text-xs text-red-600 font-medium text-center mt-2 flex items-center justify-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {pinError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submittingPin || !pinInput.trim()}
              className="w-full py-3 rounded-xl text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 active:scale-[0.99] shadow-md shadow-sky-600/30 transition-all disabled:opacity-50"
            >
              {submittingPin ? 'Comprobando PIN...' : 'Acceder a las Facturas'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const trimestreTexto = tokenInfo?.trimestre > 0 
    ? `${tokenInfo.trimestre}º Trimestre (${tokenInfo.ano})` 
    : `Ejercicio Completo (${tokenInfo?.ano})`;

  const zipDownloadUrl = `/api/export/zip?ano=${tokenInfo?.ano}${tokenInfo?.trimestre > 0 ? `&trimestre=${tokenInfo.trimestre}` : ''}`;
  const excelDownloadUrl = `/api/export/excel?ano=${tokenInfo?.ano}${tokenInfo?.trimestre > 0 ? `&trimestre=${tokenInfo.trimestre}` : ''}`;
  const contasolDownloadUrl = `/api/export/contasol?ano=${tokenInfo?.ano}${tokenInfo?.trimestre > 0 ? `&trimestre=${tokenInfo.trimestre}` : ''}`;

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-sky-950 to-indigo-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/20 text-sky-200 text-xs font-semibold border border-sky-400/30">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
              <span>Portal de Colaboración Fiscal &bull; Gestoría & Asesoría</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Cierre Fiscal &bull; {trimestreTexto}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
              <span className="flex items-center gap-1.5 font-medium">
                <Building2 className="w-4 h-4 text-sky-400" />
                Titular: <strong className="text-white">{settings?.nombre_titular}</strong> (CIF: {settings?.cif_titular || 'No configurado'})
              </span>
              <span>&bull;</span>
              <span>Régimen: <strong className="text-white">{settings?.regimen_iva}</strong></span>
              {tokenInfo?.nombre_gestor && (
                <>
                  <span>&bull;</span>
                  <span>Destinado a: <strong className="text-sky-300">{tokenInfo.nombre_gestor}</strong></span>
                </>
              )}
            </div>
          </div>

          {/* Quick Download Buttons */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <a
              href={zipDownloadUrl}
              download
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-bold bg-white text-slate-900 hover:bg-slate-100 shadow-lg active:scale-95 transition-all"
              title="Descargar ZIP con PDFs organizados, Excel y ficheros ContaSOL"
            >
              <Archive className="w-4 h-4 text-sky-600" />
              <span>Descargar ZIP con PDFs</span>
            </a>
            <a
              href={excelDownloadUrl}
              download
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg active:scale-95 transition-all"
              title="Descargar libro registro oficial en Excel con hojas de revisión y resumen"
            >
              <FileSpreadsheet className="w-4 h-4 text-white" />
              <span>Excel Asesoría</span>
            </a>
            <a
              href={contasolDownloadUrl}
              download
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 shadow-lg active:scale-95 transition-all"
              title="Descargar libro en formato nativo para ContaSOL (Software DELSOL)"
            >
              <Receipt className="w-4 h-4 text-slate-950" />
              <span>ContaSOL (.xlsx)</span>
            </a>
          </div>
        </div>
      </div>

      {/* Summary KPI Cards */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1">
              Total Ventas / Ingresos
            </span>
            <div className="text-2xl font-black text-emerald-600">
              {stats.total_ingresos_total.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}
            </div>
            <div className="text-xs text-slate-500 mt-2 flex items-center justify-between">
              <span>{stats.num_emitidas} facturas emitidas</span>
              <span className="font-mono">Base: {stats.total_ingresos_base.toFixed(2)} €</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1">
              Total Gastos / Compras
            </span>
            <div className="text-2xl font-black text-rose-600">
              {stats.total_gastos_total.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}
            </div>
            <div className="text-xs text-slate-500 mt-2 flex items-center justify-between">
              <span>{stats.num_recibidas} facturas recibidas</span>
              <span className="font-mono">Base: {stats.total_gastos_base.toFixed(2)} €</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1">
              Balance IVA (Modelo 303)
            </span>
            <div className={`text-2xl font-black ${stats.balance_iva >= 0 ? 'text-amber-600' : 'text-sky-600'}`}>
              {stats.balance_iva.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}
            </div>
            <div className="text-xs text-slate-500 mt-2 flex items-center justify-between">
              <span>{stats.balance_iva >= 0 ? 'A ingresar' : 'A compensar / devolver'}</span>
              <span className="font-mono">IVA Rep: {stats.total_ingresos_iva.toFixed(2)} €</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1">
              Rendimiento Neto (Mod. 130)
            </span>
            <div className="text-2xl font-black text-slate-900">
              {stats.resultado_neto.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}
            </div>
            <div className="text-xs text-slate-500 mt-2 flex items-center justify-between">
              <span>Ingresos Base - Gastos Base</span>
              <span className="font-mono">{invoices.length} docs</span>
            </div>
          </div>

        </div>
      )}

      {/* Invoices List for Accountant */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        
        {/* Table Top Controls */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50">
          
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
              {[
                { id: 'todas', label: 'Todas' },
                { id: 'recibida', label: 'Gastos' },
                { id: 'emitida', label: 'Ingresos' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterType(tab.id)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                    filterType === tab.id
                      ? 'bg-white text-sky-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400 font-medium">
              {filteredInvoices.length} de {invoices.length} facturas
            </span>
          </div>

          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar por emisor, cliente, CIF, concepto o nº..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Nº Factura</th>
                <th className="py-3 px-4">Contraparte</th>
                <th className="py-3 px-4">CIF / NIF</th>
                <th className="py-3 px-4">Concepto</th>
                <th className="py-3 px-4 text-right">Base</th>
                <th className="py-3 px-4 text-right">IVA</th>
                <th className="py-3 px-4 text-right">IRPF</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-center">Deducible</th>
                <th className="py-3 px-4 text-center">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    No hay facturas que coincidan con los criterios de búsqueda.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const isEmitida = inv.tipo === 'emitida';
                  const contraparteNombre = isEmitida ? inv.receptor_nombre || 'Cliente Final' : inv.emisor_nombre;
                  const contraparteCif = isEmitida ? inv.receptor_cif || '-' : inv.emisor_cif;
                  const fileUrl = inv.archivo_ruta ? `/api/files/${inv.archivo_ruta.replace(/^\//, '')}?portal_token=${encodeURIComponent(token)}${activePin ? `&pin=${encodeURIComponent(activePin)}` : ''}` : null;
                  const isPdf = inv.archivo_mime?.includes('pdf') || inv.archivo_nombre_original?.toLowerCase().endsWith('.pdf') || false;

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          isEmitida 
                            ? 'bg-emerald-100 text-emerald-800' 
                            : 'bg-indigo-100 text-indigo-800'
                        }`}>
                          {isEmitida ? 'Emitida' : 'Recibida'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {inv.fecha}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-800">
                        {inv.numero_factura}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 max-w-[180px] truncate" title={contraparteNombre}>
                        {contraparteNombre}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {contraparteCif}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-[200px] truncate" title={inv.concepto}>
                        {inv.concepto || '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700">
                        {inv.base_imponible.toFixed(2)} €
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500">
                        {inv.cuota_iva > 0 ? `${inv.cuota_iva.toFixed(2)} € (${inv.tipo_iva < 0 ? 'Múltiple' : `${inv.tipo_iva}%`})` : '0.00 €'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500">
                        {inv.cuota_irpf > 0 ? `-${inv.cuota_irpf.toFixed(2)} €` : '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                        {inv.total.toFixed(2)} €
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          inv.deducibilidad === 'ticket_simplificado'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {inv.deducibilidad === 'ticket_simplificado' ? 'Ticket' : '100%'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {fileUrl ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setPreviewFile({
                                url: fileUrl,
                                title: `${inv.numero_factura} - ${contraparteNombre}`,
                                isPdf,
                              })}
                              className="p-1 rounded text-sky-600 hover:text-sky-800 hover:bg-sky-50 transition-colors"
                              title="Previsualizar Justificante"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <a
                              href={fileUrl}
                              download={inv.archivo_nombre_original || 'factura.pdf'}
                              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                              title="Descargar archivo"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                          </div>
                        ) : (
                          <span className="text-slate-300 text-[10px]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

      </div>

      {/* PDF / Image Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <span className="font-bold text-sm text-slate-800 truncate">
                {previewFile.title}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={previewFile.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-sky-600 hover:text-sky-800 inline-flex items-center gap-1 font-medium mr-2"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Abrir pestaña
                </a>
                <button
                  onClick={() => setPreviewFile(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 p-2 overflow-hidden flex items-center justify-center">
              {previewFile.isPdf ? (
                <iframe
                  src={`${previewFile.url}#toolbar=1`}
                  className="w-full h-full border-0 rounded-lg"
                  title="Document Preview"
                />
              ) : (
                <img
                  src={previewFile.url}
                  alt={previewFile.title}
                  className="max-h-full max-w-full object-contain rounded-lg shadow-sm"
                />
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
