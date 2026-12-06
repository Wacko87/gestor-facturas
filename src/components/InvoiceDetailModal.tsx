'use client';

import React, { useState, useEffect } from 'react';
import { 
  X, 
  Save, 
  Trash2, 
  Download, 
  FileText, 
  ExternalLink, 
  AlertCircle,
  Building,
  Calendar,
  CreditCard,
  DollarSign,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Sparkles
} from 'lucide-react';
import { Invoice, CATEGORIAS_GASTOS, CATEGORIAS_INGRESOS } from '@/lib/types';
import { auditInvoiceLegality, FiscalAuditResult } from '@/lib/fiscalAudit';

interface InvoiceDetailModalProps {
  invoice: Invoice | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (updated: Invoice) => void;
  onDelete: (id: number) => void;
}

export default function InvoiceDetailModal({
  invoice,
  isOpen,
  onClose,
  onUpdate,
  onDelete,
}: InvoiceDetailModalProps) {
  const [formData, setFormData] = useState<Partial<Invoice>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [titularCif, setTitularCif] = useState<string>('');
  const [showAuditDetails, setShowAuditDetails] = useState<boolean>(true);

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.settings?.cif_titular) {
          setTitularCif(d.settings.cif_titular);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (invoice) {
      setFormData({ ...invoice });
      setError(null);
    }
  }, [invoice]);

  if (!isOpen || !invoice) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const updated: any = { ...prev, [name]: value };

      const base = parseFloat(name === 'base_imponible' ? value : String(updated.base_imponible || 0)) || 0;
      const tipoIva = parseFloat(name === 'tipo_iva' ? value : String(updated.tipo_iva ?? 21));
      const tipoIrpf = parseFloat(name === 'tipo_irpf' ? value : String(updated.tipo_irpf || 0)) || 0;
      let cuotaIva = parseFloat(name === 'cuota_iva' ? value : String(updated.cuota_iva || 0)) || 0;
      let cuotaIrpf = parseFloat(name === 'cuota_irpf' ? value : String(updated.cuota_irpf || 0)) || 0;

      if (name === 'tipo_iva') {
        if (tipoIva >= 0) {
          cuotaIva = Number((base * (tipoIva / 100)).toFixed(2));
          updated.cuota_iva = cuotaIva;
        }
      } else if (name === 'base_imponible') {
        if (tipoIva >= 0) {
          cuotaIva = Number((base * (tipoIva / 100)).toFixed(2));
          updated.cuota_iva = cuotaIva;
        }
        if (tipoIrpf > 0) {
          cuotaIrpf = Number((base * (tipoIrpf / 100)).toFixed(2));
          updated.cuota_irpf = cuotaIrpf;
        }
      } else if (name === 'tipo_irpf') {
        cuotaIrpf = Number((base * (tipoIrpf / 100)).toFixed(2));
        updated.cuota_irpf = cuotaIrpf;
      } else if (name === 'cuota_iva') {
        cuotaIva = parseFloat(value) || 0;
        updated.cuota_iva = cuotaIva;
        const exp21 = Number((base * 0.21).toFixed(2));
        const exp10 = Number((base * 0.10).toFixed(2));
        const exp4 = Number((base * 0.04).toFixed(2));
        if (base > 0 && cuotaIva !== exp21 && cuotaIva !== exp10 && cuotaIva !== exp4 && cuotaIva !== 0) {
          updated.tipo_iva = -1;
        }
      } else if (name === 'cuota_irpf') {
        cuotaIrpf = parseFloat(value) || 0;
        updated.cuota_irpf = cuotaIrpf;
      }

      if (name === 'total') {
        updated.total = parseFloat(value) || 0;
      } else if (['base_imponible', 'tipo_iva', 'cuota_iva', 'tipo_irpf', 'cuota_irpf'].includes(name)) {
        updated.total = Number((base + cuotaIva - cuotaIrpf).toFixed(2));
      }

      return updated;
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Error al guardar factura');
      onUpdate(data.invoice);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('¿Seguro que deseas eliminar permanentemente esta factura y su archivo?')) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Error al eliminar factura');
      onDelete(invoice.id);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const fileUrl = invoice.archivo_ruta ? `/api/files/${invoice.archivo_ruta.replace(/^\//, '')}` : null;
  const isPdf = invoice.archivo_mime?.includes('pdf') || invoice.archivo_nombre_original?.toLowerCase().endsWith('.pdf');
  const audit = auditInvoiceLegality(formData, titularCif);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <span className={`px-2.5 py-1 text-xs font-bold rounded-md uppercase tracking-wider ${
              formData.tipo === 'emitida' 
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
            }`}>
              {formData.tipo === 'emitida' ? 'Factura Emitida (Ingreso)' : 'Factura Recibida (Gasto)'}
            </span>
            <h2 className="text-lg font-bold text-slate-800">
              {formData.numero_factura || 'Factura sin número'}
            </h2>
            <span className="text-sm text-slate-500">
              ({formData.fecha})
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Left Column: Document Preview (if exists) */}
          <div className="lg:col-span-5 flex flex-col bg-slate-100 rounded-xl p-3 border border-slate-200 min-h-[350px]">
            <div className="flex items-center justify-between mb-2 px-1">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5" />
                Justificante Original
              </span>
              {fileUrl && (
                <div className="flex items-center gap-2">
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-sky-600 hover:text-sky-800 inline-flex items-center gap-1 font-medium"
                  >
                    <ExternalLink className="w-3 h-3" /> Abrir pestaña
                  </a>
                  <a
                    href={fileUrl}
                    download={invoice.archivo_nombre_original || 'factura.pdf'}
                    className="text-xs text-slate-600 hover:text-slate-800 inline-flex items-center gap-1 font-medium"
                  >
                    <Download className="w-3 h-3" /> Descargar
                  </a>
                </div>
              )}
            </div>

            <div className="flex-1 rounded-lg bg-white overflow-hidden border border-slate-200 flex items-center justify-center">
              {fileUrl ? (
                isPdf ? (
                  <iframe
                    src={`${fileUrl}#toolbar=0`}
                    className="w-full h-full min-h-[420px] border-0"
                    title="Vista previa PDF"
                  />
                ) : (
                  <img
                    src={fileUrl}
                    alt="Factura"
                    className="max-h-[420px] max-w-full object-contain p-2"
                  />
                )
              ) : (
                <div className="text-center p-6 text-slate-400">
                  <FileText className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p className="text-sm font-medium">Sin archivo adjunto</p>
                  <p className="text-xs text-slate-400 mt-1">Factura creada por registro manual</p>
                </div>
              )}
            </div>

            {invoice.archivo_ruta && (
              <div className="mt-2 text-[10px] text-slate-500 font-mono px-2 py-1.5 bg-slate-200/70 rounded-lg truncate" title={invoice.archivo_ruta}>
                📁 Ruta: <span className="text-slate-700 font-semibold">{invoice.archivo_ruta}</span>
              </div>
            )}
          </div>

          {/* Right Column: Editable Form Fields */}
          <div className="lg:col-span-7 space-y-4">
            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Opción 6: Auditoría Legal AEAT RD 1619/2012 */}
            <div className={`p-4 rounded-2xl border transition-all ${
              audit.score >= 85
                ? 'bg-emerald-50/70 border-emerald-200'
                : audit.score >= 60
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-rose-50/70 border-rose-200'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {audit.score >= 85 ? (
                    <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : (
                    <ShieldAlert className={`w-5 h-5 shrink-0 ${audit.score >= 60 ? 'text-amber-600' : 'text-rose-600'}`} />
                  )}
                  <div>
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wide flex items-center gap-2">
                      Auditoría Legal AEAT (RD 1619/2012)
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        audit.score >= 85
                          ? 'bg-emerald-100 text-emerald-800'
                          : audit.score >= 60
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {audit.score}/100 Puntos
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-600 block mt-0.5">
                      Riesgo {audit.nivelRiesgo.toUpperCase()} &bull; {audit.recomendacionGestor}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAuditDetails(!showAuditDetails)}
                  className="text-xs text-slate-500 hover:text-slate-800 font-semibold flex items-center gap-1 p-1 rounded-lg hover:bg-white/60 transition-colors"
                >
                  <span>{showAuditDetails ? 'Ocultar' : 'Checklist'}</span>
                  {showAuditDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>

              {showAuditDetails && (
                <div className="mt-3 pt-3 border-t border-slate-200/60 space-y-2 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {audit.checklist.map((item, idx) => (
                      <div key={idx} className="p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-0.5">
                        <div className="flex items-center gap-1.5 font-bold text-slate-800 text-[11px]">
                          {item.cumple ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          )}
                          <span className={item.cumple ? 'text-slate-800' : 'text-rose-700'}>{item.titulo}</span>
                        </div>
                        <p className="text-[10px] text-slate-500 pl-5 leading-tight">
                          {item.detalle}
                        </p>
                      </div>
                    ))}
                  </div>

                  {audit.advertencias.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-rose-100/70 border border-rose-200 text-rose-800 text-[11px] space-y-1">
                      <span className="font-bold block">⚠️ Alertas ante inspección de Hacienda:</span>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {audit.advertencias.map((adv, i) => (
                          <li key={i}>{adv}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Factura</label>
                <select
                  name="tipo"
                  value={formData.tipo || 'recibida'}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                >
                  <option value="recibida">Recibida / Gasto (Proveedor)</option>
                  <option value="emitida">Emitida / Venta (Cliente)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nº Factura / Serie</label>
                <input
                  type="text"
                  name="numero_factura"
                  value={formData.numero_factura || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha de Expedición</label>
                <input
                  type="date"
                  name="fecha"
                  value={formData.fecha || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha Vencimiento (Pago/Cobro)</label>
                <input
                  type="date"
                  name="fecha_vencimiento"
                  value={formData.fecha_vencimiento || formData.fecha || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Categoría Contable</label>
                <select
                  name="categoria"
                  value={formData.categoria || ''}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                >
                  {(formData.tipo === 'emitida' ? CATEGORIAS_INGRESOS : CATEGORIAS_GASTOS).map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="General">General / Otros</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Deducibilidad Fiscal</label>
                <select
                  name="deducibilidad"
                  value={formData.deducibilidad || 'total'}
                  onChange={handleChange}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none font-medium"
                >
                  <option value="total">🟢 Deducible 100% (Factura completa)</option>
                  <option value="ticket_simplificado">🟡 Ticket Simplificado (IVA No deducible)</option>
                  <option value="parcial">🟠 Deducible Parcial (50% / Mixto)</option>
                </select>
              </div>

            </div>

            {/* Contraparte: Emisor & Receptor */}
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                {formData.tipo === 'emitida' ? 'Tus Datos (Emisor) y Cliente (Receptor)' : 'Datos del Proveedor (Emisor)'}
              </span>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Emisor (Nombre / Empresa)</label>
                  <input
                    type="text"
                    name="emisor_nombre"
                    value={formData.emisor_nombre || ''}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">CIF / NIF Emisor</label>
                  <input
                    type="text"
                    name="emisor_cif"
                    value={formData.emisor_cif || ''}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Receptor (Cliente o Titular)</label>
                  <input
                    type="text"
                    name="receptor_nombre"
                    value={formData.receptor_nombre || ''}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">CIF / NIF Receptor</label>
                  <input
                    type="text"
                    name="receptor_cif"
                    value={formData.receptor_cif || ''}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Concepto */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Concepto / Descripción</label>
              <textarea
                name="concepto"
                rows={2}
                value={formData.concepto || ''}
                onChange={handleChange}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            {/* Desglose de Productos / Líneas si existen */}
            {formData.items && formData.items.length > 0 && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block mb-2">
                  Líneas de Productos / Servicios ({formData.items.length})
                </span>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="pb-1">Descripción</th>
                        <th className="pb-1 text-center">Cant.</th>
                        <th className="pb-1 text-right">Precio Ud.</th>
                        <th className="pb-1 text-center">% IVA</th>
                        <th className="pb-1 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {formData.items.map((it, idx) => (
                        <tr key={idx} className="hover:bg-white">
                          <td className="py-1.5 font-medium text-slate-800">{it.descripcion}</td>
                          <td className="py-1.5 text-center text-slate-500 font-mono">{it.cantidad}</td>
                          <td className="py-1.5 text-right text-slate-500 font-mono">{it.precio_unitario?.toFixed(2)} €</td>
                          <td className="py-1.5 text-center text-slate-500 font-mono font-semibold">{it.tipo_iva !== undefined ? `${it.tipo_iva}%` : '-'}</td>
                          <td className="py-1.5 text-right font-bold text-slate-800 font-mono">{it.total_linea?.toFixed(2)} €</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Desglose Económico & Fiscal */}
            <div className="p-4 bg-sky-50/60 rounded-xl border border-sky-100">
              <span className="text-xs font-bold text-sky-900 uppercase tracking-wide block mb-3">
                Desglose Económico e Impuestos
              </span>
              
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Base Imponible (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="base_imponible"
                    value={formData.base_imponible ?? 0}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">% IVA</label>
                  <select
                    name="tipo_iva"
                    value={formData.tipo_iva ?? 21}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                  >
                    <option value={21}>21% (General)</option>
                    <option value={10}>10% (Reducido)</option>
                    <option value={4}>4% (Superred.)</option>
                    <option value={0}>0% (Exento)</option>
                    <option value={-1}>Múltiple / Mixto (Varios tipos)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Cuota IVA (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="cuota_iva"
                    value={formData.cuota_iva ?? 0}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">% IRPF (Ret.)</label>
                  <select
                    name="tipo_irpf"
                    value={formData.tipo_irpf ?? 0}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value={0}>0% (Sin retención)</option>
                    <option value={15}>15% (Profesional)</option>
                    <option value={7}>7% (Nuevo Autónomo)</option>
                    <option value={19}>19% (Alquileres)</option>
                  </select>
                </div>
              </div>

              {Number(formData.tipo_iva) === -1 && (
                <div className="mt-3 p-3 bg-amber-50/90 border border-amber-200 rounded-xl text-xs text-amber-900">
                  <div className="flex items-center gap-1.5 font-bold mb-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>Factura con tipos de IVA múltiples o mixtos</span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] mt-1">
                    {formData.desglose_iva && formData.desglose_iva.length > 0 ? (
                      formData.desglose_iva.map((d: any, i: number) => (
                        <span key={i} className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-amber-950 font-medium shadow-xs">
                          Base: <b>{(d.base || 0).toFixed(2)} €</b> al <b>{d.tipo_iva}%</b> = <b>{(d.cuota_iva || 0).toFixed(2)} €</b>
                        </span>
                      ))
                    ) : (
                      <span className="text-amber-800">
                        La cuota total de IVA ({Number(formData.cuota_iva || 0).toFixed(2)} €) procede del sumatorio de los diferentes tipos de IVA desglosados en el documento.
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-sky-200">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Retención IRPF (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="cuota_irpf"
                    value={formData.cuota_irpf ?? 0}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Estado de Pago</label>
                  <select
                    name="estado_pago"
                    value={formData.estado_pago || 'pendiente'}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value="pendiente">Pendiente de Pago</option>
                    <option value="pagada">Pagada / Cobrada</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-sky-900 mb-1">Total Factura (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="total"
                    value={formData.total ?? 0}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 rounded-lg border-2 border-sky-500 bg-white text-base font-extrabold text-sky-900"
                  />
                </div>
              </div>

            </div>

            {/* Estado Asesoría */}
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 block">Envío a Asesoría / Gestor</span>
                <span className="text-[11px] text-slate-500">
                  {formData.informada_asesoria 
                    ? `Marcada como enviada a la asesoría${formData.fecha_informada ? ` (${formData.fecha_informada})` : ''}.` 
                    : 'Esta factura aún está pendiente de enviar a la asesoría.'}
                </span>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white cursor-pointer hover:bg-slate-100 transition-colors">
                <input
                  type="checkbox"
                  name="informada_asesoria"
                  checked={Boolean(formData.informada_asesoria)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setFormData((prev) => ({
                      ...prev,
                      informada_asesoria: checked ? 1 : 0,
                      fecha_informada: checked ? (prev?.fecha_informada || new Date().toISOString().split('T')[0]) : undefined,
                    }));
                  }}
                  className="w-4 h-4 text-sky-600 rounded border-slate-300 focus:ring-sky-500"
                />
                <span className="text-xs font-bold text-slate-700">
                  {formData.informada_asesoria ? 'Informada' : 'Pendiente'}
                </span>
              </label>
            </div>

          </div>

        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between bg-slate-50">
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>{isDeleting ? 'Eliminando...' : 'Eliminar'}</span>
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 active:scale-95 rounded-lg shadow-sm shadow-sky-600/30 transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
