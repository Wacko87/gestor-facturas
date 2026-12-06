'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { 
  UploadCloud, 
  FileText, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  Key, 
  Save, 
  X, 
  Plus, 
  FileCheck, 
  ArrowRight,
  Eye,
  RefreshCw,
  ExternalLink,
  Inbox,
  Tag
} from 'lucide-react';
import { Invoice, CATEGORIAS_GASTOS, CATEGORIAS_INGRESOS } from '@/lib/types';

interface QueueItem {
  id: string;
  file: File;
  status: 'uploading' | 'analyzing' | 'ready' | 'error' | 'saved';
  errorMsg?: string;
  extracted?: any;
  fileInfo?: {
    originalName: string;
    savedPath: string;
    mimeType: string;
    size: number;
    url: string;
  };
}

export default function UploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [apiKey, setApiKey] = useState<string>('');
  const [hasApiKey, setHasApiKey] = useState<boolean>(true);
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [isSavingKey, setIsSavingKey] = useState(false);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeItem, setActiveItem] = useState<QueueItem | null>(null);
  const [formData, setFormData] = useState<any>(null);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Email sync state
  const [isSyncingEmail, setIsSyncingEmail] = useState(false);
  const [emailSyncResult, setEmailSyncResult] = useState<any>(null);
  const [periodoEmail, setPeriodoEmail] = useState<'30_dias' | '90_dias' | 'desde_hoy' | 'no_leidos' | 'ano_actual' | 'todo'>('30_dias');
  const [marcarLeidos, setMarcarLeidos] = useState(false);
  const [forceRescan, setForceRescan] = useState(false);
  const [imapFolder, setImapFolder] = useState<string>('Facturas');
  const [availableFolders, setAvailableFolders] = useState<string[]>(['Facturas', 'INBOX']);
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);

  const handleDetectFolders = async () => {
    setIsLoadingFolders(true);
    try {
      const res = await fetch('/api/inbox/folders');
      const text = await res.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Respuesta no válida del servidor (${res.status})`);
      }
      if (data.success && Array.isArray(data.folders) && data.folders.length > 0) {
        setAvailableFolders(data.folders);
        // Si la carpeta actual no está en la lista pero existe una que contenga 'factura', seleccionarla
        const invoiceFolder = data.folders.find((f: string) => f.toLowerCase().includes('factura'));
        if (invoiceFolder && imapFolder === 'INBOX') {
          setImapFolder(invoiceFolder);
        }
      }
    } catch (err) {
      console.error('Error detectando carpetas IMAP:', err);
    } finally {
      setIsLoadingFolders(false);
    }
  };

  const handleSyncEmail = async () => {
    setIsSyncingEmail(true);
    setEmailSyncResult(null);
    try {
      const res = await fetch('/api/inbox/sync', { 
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          periodo: periodoEmail, 
          marcarLeidos,
          folder: imapFolder.trim() || 'Facturas',
          saveAsDefault: true,
          forceRescan,
        }),
      });

      const text = await res.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        if (res.status === 504 || text.includes('504 Gateway Time-out')) {
          throw new Error('El servidor tardó más del tiempo límite de conexión (504 Gateway Timeout). El escaneo de facturas puede haberse completado o continuar en curso en el servidor.');
        }
        throw new Error(`Error inesperado del servidor (${res.status}): ${text.slice(0, 150)}`);
      }

      setEmailSyncResult(data);
      if (data.success && data.invoicesCreated?.length > 0) {
        setSaveSuccessMsg(`¡Se han importado ${data.invoicesCreated.length} facturas de la etiqueta "${data.folderScanned || imapFolder}"!`);
      }
    } catch (err: any) {
      setEmailSyncResult({ success: false, errors: [err.message] });
    } finally {
      setIsSyncingEmail(false);
    }
  };

  // Fetch settings to check API Key & IMAP folder
  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.settings) {
          const hasKey = Boolean(data.settings.has_gemini_api_key || (data.settings.gemini_api_key && !data.settings.gemini_api_key.includes('•')));
          setHasApiKey(hasKey || Boolean(data.settings.gemini_api_key));
          if (data.settings.gemini_api_key && !data.settings.gemini_api_key.includes('•')) {
            setApiKey(data.settings.gemini_api_key);
          } else {
            setApiKey('');
          }
          if (data.settings.imap_folder) {
            setImapFolder(data.settings.imap_folder);
          }
        }
      })
      .catch((err) => console.error(err));
  }, []);

  const handleSaveApiKey = async () => {
    if (!apiKeyInput.trim()) return;
    setIsSavingKey(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gemini_api_key: apiKeyInput.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setApiKey(apiKeyInput.trim());
        setHasApiKey(true);
        setApiKeyInput('');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const newItems: QueueItem[] = Array.from(files).map((f) => ({
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      file: f,
      status: 'uploading',
    }));

    setQueue((prev) => [...prev, ...newItems]);

    // Process queued items with controlled concurrency (max 2 parallel) to prevent Gemini 429 quota spikes
    const processControlledQueue = async (items: QueueItem[], maxConcurrent = 2) => {
      const pool = new Set<Promise<void>>();
      for (const item of items) {
        const p = processQueueItem(item).finally(() => pool.delete(p));
        pool.add(p);
        if (pool.size >= maxConcurrent) {
          await Promise.race(pool);
        }
      }
      await Promise.all(pool);
    };

    processControlledQueue(newItems);
  };

  const processQueueItem = async (item: QueueItem) => {
    // 1. Upload & OCR
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'analyzing' } : q))
    );

    const data = new FormData();
    data.append('file', item.file);
    if (apiKey && !apiKey.includes('•') && apiKey.trim().length > 5) {
      data.append('apiKey', apiKey.trim());
    }

    try {
      const res = await fetch('/api/invoices/ocr', {
        method: 'POST',
        body: data,
      });
      const result = await res.json();

      if (result.success && result.data) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'ready',
                  extracted: result.data,
                  fileInfo: result.fileInfo,
                }
              : q
          )
        );

        // If no item is currently active in editor, load this one
        setActiveItem((cur) => {
          if (!cur || cur.status === 'saved') {
            loadItemIntoForm({
              ...item,
              status: 'ready',
              extracted: result.data,
              fileInfo: result.fileInfo,
            });
            return {
              ...item,
              status: 'ready',
              extracted: result.data,
              fileInfo: result.fileInfo,
            };
          }
          return cur;
        });
      } else {
        // AI error or extraction error, but file might be saved
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'error',
                  errorMsg: result.error || 'Error al procesar con IA',
                  fileInfo: result.fileInfo,
                  extracted: {
                    tipo: 'recibida',
                    numero_factura: '',
                    fecha: new Date().toISOString().split('T')[0],
                    emisor_nombre: '',
                    emisor_cif: '',
                    concepto: item.file.name,
                    categoria: 'General',
                    base_imponible: 0,
                    tipo_iva: 21,
                    cuota_iva: 0,
                    tipo_irpf: 0,
                    cuota_irpf: 0,
                    total: 0,
                  },
                }
              : q
          )
        );
      }
    } catch (err: any) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'error', errorMsg: err.message || 'Error de conexión' }
            : q
        )
      );
    }
  };

  const loadItemIntoForm = (item: QueueItem) => {
    setActiveItem(item);
    const ext = item.extracted || {};
    const base = Number(ext.base_imponible) || 0;
    const cuotaIva = Number(ext.cuota_iva) || 0;
    let tipoIva = ext.tipo_iva !== undefined ? Number(ext.tipo_iva) : 21;

    // Detect if invoice has multiple VAT rates or if cuota doesn't match standard single rate
    if (
      (Array.isArray(ext.desglose_iva) && ext.desglose_iva.length > 1) ||
      tipoIva === -1 ||
      (base > 0 && Math.abs(cuotaIva - Number((base * (tipoIva / 100)).toFixed(2))) > 0.10)
    ) {
      tipoIva = -1;
    }

    setFormData({
      tipo: ext.tipo || 'recibida',
      numero_factura: ext.numero_factura || '',
      fecha: ext.fecha || new Date().toISOString().split('T')[0],
      fecha_vencimiento: ext.fecha_vencimiento || ext.fecha || new Date().toISOString().split('T')[0],
      emisor_nombre: ext.emisor_nombre || '',
      emisor_cif: ext.emisor_cif || '',
      receptor_nombre: ext.receptor_nombre || '',
      receptor_cif: ext.receptor_cif || '',
      concepto: ext.concepto || '',
      categoria: ext.categoria || 'Otros Gastos Deducibles',
      base_imponible: base,
      tipo_iva: tipoIva,
      cuota_iva: cuotaIva,
      tipo_irpf: ext.tipo_irpf ?? 0,
      cuota_irpf: ext.cuota_irpf ?? 0,
      total: ext.total ?? Number((base + cuotaIva - (ext.cuota_irpf || 0)).toFixed(2)),
      metodo_pago: ext.metodo_pago || 'Transferencia',
      estado_pago: 'pendiente',
      deducibilidad: ext.deducibilidad || 'total',
      motivo_deducibilidad: ext.motivo_deducibilidad || '',
      desglose_iva: ext.desglose_iva || [],
      items: ext.items || [],
      archivo_nombre_original: item.fileInfo?.originalName || item.file.name,
      archivo_ruta: item.fileInfo?.savedPath || '',
      archivo_mime: item.fileInfo?.mimeType || item.file.type,
      ocr_raw: JSON.stringify(item.extracted || {}),
    });
  };

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev: any) => {
      const updated = { ...prev, [name]: value };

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

  const handleSaveInvoice = async () => {
    if (!formData) return;
    setIsSavingInvoice(true);
    setSaveSuccessMsg(null);

    try {
      let res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      let data = await res.json();

      if (res.status === 409 && data.isDuplicate) {
        const force = confirm(`⚠️ ${data.error}\n\n¿Quieres forzar el guardado de este duplicado de todas formas?`);
        if (!force) {
          setIsSavingInvoice(false);
          return;
        }
        res = await fetch('/api/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...formData, force_duplicate: true }),
        });
        data = await res.json();
      }

      if (!data.success) throw new Error(data.error || 'Error al guardar factura');

      setSaveSuccessMsg(`¡Factura ${formData.numero_factura} guardada con éxito!`);

      // Update queue item status to saved
      if (activeItem) {
        setQueue((prev) =>
          prev.map((q) => (q.id === activeItem.id ? { ...q, status: 'saved' } : q))
        );
      }

      // Automatically move to next ready item if any
      const nextItem = queue.find((q) => q.id !== activeItem?.id && (q.status === 'ready' || q.status === 'error'));
      if (nextItem) {
        loadItemIntoForm(nextItem);
      } else {
        setActiveItem(null);
        setFormData(null);
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSavingInvoice(false);
    }
  };

  return (
    <div className="space-y-8">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
            <UploadCloud className="w-7 h-7 text-sky-600" />
            <span>Subida y Extracción Inteligente por IA</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Arrastra tus facturas o tickets (PDF o fotos). Gemini 3.8 Flash detectará automáticamente proveedor, NIF, bases, IVAs y retenciones.
          </p>
        </div>

        {hasApiKey && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
            <span>Motor IA Gemini Activo</span>
          </div>
        )}
      </div>

      {/* API Key Missing Notice */}
      {!hasApiKey && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Key className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-amber-900">
                Configura tu API Key de Google Gemini para activar el OCR automático
              </h3>
              <p className="text-xs text-amber-700 mt-0.5">
                Para que la IA lea tus facturas gratis y con máxima precisión, introduce tu clave de Google AI Studio. Si no tienes una, puedes conseguirla en 1 minuto en ai.google.dev.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <input
              type="password"
              placeholder="AIzaSy..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl border border-amber-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 w-full md:w-64"
            />
            <button
              onClick={handleSaveApiKey}
              disabled={isSavingKey || !apiKeyInput.trim()}
              className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl active:scale-95 transition-all disabled:opacity-50 shrink-0"
            >
              {isSavingKey ? 'Guardando...' : 'Guardar Clave'}
            </button>
          </div>
        </div>
      )}

      {/* IMAP Quick Ingestion Card */}
      <div className="bg-gradient-to-r from-teal-900 via-slate-900 to-slate-900 rounded-3xl p-5 sm:p-6 text-white shadow-md border border-teal-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300 shrink-0">
            <Inbox className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-400/30">
                Buzón de Email IMAP
              </span>
              <span className="text-xs text-teal-200">Importación Desatendida</span>
            </div>
            <h3 className="text-base font-bold text-white mt-1">
              ¿Tus proveedores te envían las facturas por correo?
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Escanea únicamente los correos con la etiqueta elegida (ej. <strong className="text-teal-300">Facturas</strong>). Gemini extraerá los PDFs y los archivará en segundos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          
          {/* Label / Folder Selector */}
          <div className="flex items-center gap-1.5 bg-slate-800/90 border border-teal-500/40 rounded-xl px-2.5 py-1.5 text-xs">
            <Tag className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span className="text-[11px] font-bold text-teal-300">Etiqueta:</span>
            <input
              type="text"
              value={imapFolder}
              onChange={(e) => setImapFolder(e.target.value)}
              list="detected-folders-list"
              placeholder="Facturas"
              className="bg-transparent text-white font-mono text-xs w-24 sm:w-28 focus:outline-none placeholder:text-slate-500"
              title="Nombre de la etiqueta de Gmail o carpeta IMAP que contiene tus facturas"
            />
            <datalist id="detected-folders-list">
              {availableFolders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={handleDetectFolders}
              disabled={isLoadingFolders}
              className="p-1 rounded text-teal-300 hover:text-white hover:bg-teal-700/50 transition-colors cursor-pointer"
              title="Detectar etiquetas de tu cuenta de correo"
            >
              <RefreshCw className={`w-3 h-3 ${isLoadingFolders ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Period Selector */}
          <div className="flex items-center gap-2">
            <select
              value={periodoEmail}
              onChange={(e: any) => setPeriodoEmail(e.target.value)}
              className="px-3 py-2 bg-slate-800 text-teal-100 border border-teal-500/40 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-400"
            >
              <option value="desde_hoy">⚡ Solo facturas de hoy (Nuevas)</option>
              <option value="no_leidos">📬 Solo correos no leídos</option>
              <option value="30_dias">📅 Últimos 30 días</option>
              <option value="90_dias">📊 Últimos 90 días (Trimestre actual)</option>
              <option value="ano_actual">📆 Todo el año 2026 (01/01 a hoy)</option>
              <option value="todo">🗂️ Histórico completo</option>
            </select>
          </div>

          {/* Scan Button */}
          <button
            type="button"
            onClick={handleSyncEmail}
            disabled={isSyncingEmail}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-md active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingEmail ? 'animate-spin' : ''}`} />
            <span>{isSyncingEmail ? 'Escaneando etiqueta...' : `Escanear "${imapFolder || 'Facturas'}"`}</span>
          </button>
          
          <label className="flex items-center gap-1.5 text-xs text-teal-200 hover:text-white cursor-pointer select-none">
            <input
              type="checkbox"
              checked={forceRescan}
              onChange={(e) => setForceRescan(e.target.checked)}
              className="rounded text-teal-500 focus:ring-0 bg-slate-800 border-teal-500/40"
            />
            <span>Reanalizar todo</span>
          </label>

          <button
            type="button"
            onClick={() => router.push('/settings')}
            className="text-xs text-teal-200 hover:text-white underline font-semibold text-center ml-1"
          >
            Ajustes IMAP
          </button>
        </div>
      </div>

      {emailSyncResult && (
        <div className={`p-4 rounded-2xl border text-xs ${
          emailSyncResult.success ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
        }`}>
          <div className="font-bold flex items-center gap-2 mb-1 text-sm">
            {emailSyncResult.success ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
            <span>
              {emailSyncResult.success 
                ? (emailSyncResult.invoicesCreated?.length > 0 
                    ? `¡Completado! Se escaneó la etiqueta "${emailSyncResult.folderScanned || imapFolder}" y se importaron ${emailSyncResult.invoicesCreated.length} facturas nuevas.` 
                    : `No hay facturas nuevas pendientes en la etiqueta "${emailSyncResult.folderScanned || imapFolder}".`)
                : 'Error al escanear el buzón de correo.'}
            </span>
          </div>
          <p className="text-slate-600">
            Etiqueta examinada: <b>{emailSyncResult.folderScanned || imapFolder}</b> | Emails revisados en esta tanda: <b>{emailSyncResult.scannedEmails || 0}</b> | Duplicados ya registrados: <b>{emailSyncResult.duplicatesSkipped || 0}</b>
          </p>

          {emailSyncResult.hasMore && (
            <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                ⚡ Quedan aproximadamente <b>{emailSyncResult.remainingCount}</b> correos pendientes en esta etiqueta.
              </span>
              <button
                type="button"
                onClick={handleSyncEmail}
                disabled={isSyncingEmail}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold rounded-lg text-xs transition-all shadow-sm cursor-pointer"
              >
                Continuar escaneando siguiente tanda
              </button>
            </div>
          )}

          {emailSyncResult.errors?.length > 0 && (
            <div className="mt-2 text-rose-700 space-y-1">
              {emailSyncResult.errors.map((err: string, i: number) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Drag & Drop Zone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className="group relative border-2 border-dashed border-slate-300 hover:border-sky-500 bg-white hover:bg-sky-50/40 rounded-3xl p-8 sm:p-12 text-center cursor-pointer transition-all shadow-sm"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        
        <div className="w-16 h-16 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform shadow-md shadow-sky-500/10">
          <UploadCloud className="w-8 h-8" />
        </div>

        <h3 className="text-lg font-bold text-slate-800">
          Haz clic o arrastra aquí tus facturas y tickets
        </h3>
        <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
          Admite archivos PDF, imágenes JPG y PNG (hasta 50 MB por archivo). Puedes subir múltiples documentos a la vez.
        </p>

        <div className="mt-4 flex items-center justify-center gap-4 text-[11px] font-medium text-slate-400">
          <span className="flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Facturas de gastos (Amazon, Google, etc.)
          </span>
          <span className="flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Facturas emitidas a clientes
          </span>
        </div>
      </div>

      {/* Queue Carousel / List (if files exist) */}
      {queue.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <span>Cola de Documentos ({queue.length})</span>
            </h3>
            <span className="text-xs text-slate-500">
              {queue.filter((q) => q.status === 'saved').length} guardadas de {queue.length}
            </span>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2">
            {queue.map((item) => {
              const isSelected = activeItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => loadItemIntoForm(item)}
                  className={`flex-shrink-0 w-64 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'border-sky-500 bg-sky-50/70 shadow-md ring-2 ring-sky-500/20'
                      : item.status === 'saved'
                      ? 'border-emerald-200 bg-emerald-50/40 opacity-70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-800 truncate" title={item.file.name}>
                        {item.file.name}
                      </span>
                    </div>

                    {item.status === 'analyzing' && (
                      <span className="p-1 text-sky-600 animate-spin">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </span>
                    )}
                    {item.status === 'ready' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800">
                        Listo
                      </span>
                    )}
                    {item.status === 'saved' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Guardada
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                        Revisar
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-[11px] text-slate-500 flex justify-between items-center">
                    <span>{(item.file.size / 1024).toFixed(0)} KB</span>
                    {item.extracted?.total !== undefined && (
                      <span className="font-bold text-slate-800">
                        {item.extracted.total.toFixed(2)} €
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Verification & Edit Workspace (Side by Side) */}
      {formData && activeItem && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden p-6 animate-in fade-in duration-200">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 mb-6 border-b border-slate-200 gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-sky-100 text-sky-600">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Revisión de Extracción: {activeItem.file.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Verifica los campos detectados por la IA. Puedes modificar cualquier dato antes de guardar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveInvoice}
                disabled={isSavingInvoice}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-700 text-white shadow-md shadow-sky-600/30 active:scale-95 transition-all disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingInvoice ? 'Guardando...' : 'Confirmar y Guardar Factura'}</span>
              </button>
            </div>
          </div>

          {saveSuccessMsg && (
            <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span className="font-semibold">{saveSuccessMsg}</span>
              </div>
              <button
                onClick={() => router.push('/invoices')}
                className="text-xs font-bold text-emerald-700 hover:underline flex items-center gap-1"
              >
                Ver en listado <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeItem.status === 'error' && activeItem.errorMsg && (
            <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">No se pudieron extraer los datos automáticamente con la IA</span>
                <span className="text-xs text-amber-800">{activeItem.errorMsg}. Puedes introducir los datos del emisor e importes manualmente a continuación.</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* Left Column: Embedded Document Viewer */}
            <div className="lg:col-span-5 bg-slate-100 rounded-2xl p-3 border border-slate-200 flex flex-col min-h-[480px]">
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> Justificante Original
                </span>
                {activeItem.fileInfo?.url && (
                  <a
                    href={activeItem.fileInfo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-sky-600 hover:text-sky-800 font-medium inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" /> Pestaña completa
                  </a>
                )}
              </div>

              <div className="flex-1 bg-white rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center">
                {activeItem.fileInfo?.url ? (
                  activeItem.file.type.includes('pdf') ? (
                    <iframe
                      src={`${activeItem.fileInfo.url}#toolbar=0`}
                      className="w-full h-full min-h-[480px] border-0"
                      title="Factura"
                    />
                  ) : (
                    <img
                      src={activeItem.fileInfo.url}
                      alt="Factura"
                      className="max-h-[480px] max-w-full object-contain p-2"
                    />
                  )
                ) : (
                  <div className="p-8 text-center text-slate-400">
                    <p className="text-xs">Cargando vista previa...</p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Pre-filled Form */}
            <div className="lg:col-span-7 space-y-4">
              
              {/* Semáforo de Deducibilidad Alert */}
              <div
                className={`p-4 rounded-2xl border flex items-start gap-3 ${
                  formData.deducibilidad === 'ticket_simplificado'
                    ? 'bg-amber-50/70 border-amber-300 text-amber-900'
                    : formData.deducibilidad === 'parcial'
                    ? 'bg-orange-50/70 border-orange-300 text-orange-900'
                    : 'bg-emerald-50/70 border-emerald-300 text-emerald-900'
                }`}
              >
                <div
                  className={`w-3 h-3 rounded-full mt-1 shrink-0 ${
                    formData.deducibilidad === 'ticket_simplificado'
                      ? 'bg-amber-500'
                      : formData.deducibilidad === 'parcial'
                      ? 'bg-orange-500'
                      : 'bg-emerald-500'
                  }`}
                />
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs uppercase tracking-wide">
                      {formData.deducibilidad === 'ticket_simplificado'
                        ? '🟡 Ticket Simplificado (Sin CIF Cliente)'
                        : formData.deducibilidad === 'parcial'
                        ? '🟠 Deducibilidad Parcial'
                        : '🟢 Factura Completa Deducible'}
                    </span>
                    <select
                      name="deducibilidad"
                      value={formData.deducibilidad || 'total'}
                      onChange={handleFormChange}
                      className="text-xs font-semibold bg-white border border-slate-300 rounded-lg px-2 py-1"
                    >
                      <option value="total">100% Deducible</option>
                      <option value="ticket_simplificado">Ticket Simplificado</option>
                      <option value="parcial">Parcial</option>
                    </select>
                  </div>
                  <p className="text-xs opacity-90 mt-1">
                    {formData.motivo_deducibilidad ||
                      (formData.deducibilidad === 'ticket_simplificado'
                        ? 'El IVA no puede deducirse en el Modelo 303 sin factura completa con tu CIF. Sí es deducible como gasto en IRPF.'
                        : 'Factura con datos fiscales válidos para deducir IVA e IRPF.')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Factura</label>
                  <select
                    name="tipo"
                    value={formData.tipo}
                    onChange={handleFormChange}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  >
                    <option value="recibida">Factura Recibida / Gasto (Proveedor)</option>
                    <option value="emitida">Factura Emitida / Ingreso (Cliente)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Nº Factura / Identificador</label>
                  <input
                    type="text"
                    name="numero_factura"
                    value={formData.numero_factura}
                    onChange={handleFormChange}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fecha de Expedición</label>
                  <input
                    type="date"
                    name="fecha"
                    value={formData.fecha}
                    onChange={handleFormChange}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fecha de Vencimiento (Pago/Cobro)</label>
                  <input
                    type="date"
                    name="fecha_vencimiento"
                    value={formData.fecha_vencimiento || formData.fecha}
                    onChange={handleFormChange}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Categoría Contable</label>
                  <select
                    name="categoria"
                    value={formData.categoria}
                    onChange={handleFormChange}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  >
                    {(formData.tipo === 'emitida' ? CATEGORIAS_INGRESOS : CATEGORIAS_GASTOS).map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value="General">General / Otros</option>
                  </select>
                </div>
              </div>

              {/* Counterparty Data */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                  {formData.tipo === 'emitida' ? 'Cliente y Emisor' : 'Datos del Proveedor (Emisor)'}
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {formData.tipo === 'emitida' ? 'Emisor (Tus Datos)' : 'Proveedor (Nombre / Razón Social)'}
                    </label>
                    <input
                      type="text"
                      name="emisor_nombre"
                      value={formData.emisor_nombre}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">CIF / NIF Proveedor</label>
                    <input
                      type="text"
                      name="emisor_cif"
                      value={formData.emisor_cif}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {formData.tipo === 'emitida' ? 'Cliente (Receptor)' : 'Receptor (Titular)'}
                    </label>
                    <input
                      type="text"
                      name="receptor_nombre"
                      value={formData.receptor_nombre}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">CIF / NIF Cliente</label>
                    <input
                      type="text"
                      name="receptor_cif"
                      value={formData.receptor_cif}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Concept */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Concepto / Descripción</label>
                <input
                  type="text"
                  name="concepto"
                  value={formData.concepto}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              {/* Items Breakdown Table */}
              {formData.items && formData.items.length > 0 && (
                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wide block mb-2">
                    Líneas de Productos / Servicios Extraídas por IA ({formData.items.length})
                  </span>
                  <div className="overflow-x-auto max-h-48 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600 font-semibold sticky top-0">
                        <tr>
                          <th className="p-2">Producto / Servicio</th>
                          <th className="p-2 text-center">Cant.</th>
                          <th className="p-2 text-right">Precio Ud.</th>
                          <th className="p-2 text-center">% IVA</th>
                          <th className="p-2 text-right">Total Línea</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {formData.items.map((it: any, idx: number) => (
                          <tr key={idx} className="hover:bg-white">
                            <td className="p-2 font-medium text-slate-900">{it.descripcion}</td>
                            <td className="p-2 text-center text-slate-600 font-mono">{it.cantidad}</td>
                            <td className="p-2 text-right text-slate-600 font-mono">{(it.precio_unitario || 0).toFixed(2)} €</td>
                            <td className="p-2 text-center text-slate-600 font-mono font-semibold">{it.tipo_iva !== undefined ? `${it.tipo_iva}%` : '-'}</td>
                            <td className="p-2 text-right font-bold text-slate-900 font-mono">{(it.total_linea || 0).toFixed(2)} €</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Economic Calculation Box */}
              <div className="p-4 bg-sky-50/70 rounded-2xl border border-sky-100">
                <span className="text-xs font-bold text-sky-900 uppercase tracking-wide block mb-3">
                  Cálculo de Impuestos y Total
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Base Imponible (€)</label>
                    <input
                      type="number"
                      step="0.01"
                      name="base_imponible"
                      value={formData.base_imponible}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">% IVA</label>
                    <select
                      name="tipo_iva"
                      value={formData.tipo_iva}
                      onChange={handleFormChange}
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
                      value={formData.cuota_iva}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">% IRPF (Ret.)</label>
                    <select
                      name="tipo_irpf"
                      value={formData.tipo_irpf}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value={0}>0% (Sin retención)</option>
                      <option value={15}>15% (Profesional)</option>
                      <option value={7}>7% (Nuevo Autónomo)</option>
                      <option value={19}>19% (Alquileres)</option>
                    </select>
                  </div>
                </div>

                {formData.tipo_iva === -1 && (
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
                      value={formData.cuota_irpf}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Método de Pago</label>
                    <input
                      type="text"
                      name="metodo_pago"
                      value={formData.metodo_pago}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-sky-900 mb-1">Total Factura (€)</label>
                    <input
                      type="number"
                      step="0.01"
                      name="total"
                      value={formData.total}
                      onChange={handleFormChange}
                      className="w-full px-3 py-1.5 rounded-lg border-2 border-sky-500 bg-white text-base font-extrabold text-sky-900"
                    />
                  </div>
                </div>

              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveInvoice}
                  disabled={isSavingInvoice}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-700 text-white shadow-lg shadow-sky-600/30 active:scale-95 transition-all disabled:opacity-50"
                >
                  <Save className="w-5 h-5" />
                  <span>{isSavingInvoice ? 'Guardando...' : 'Confirmar y Guardar Factura'}</span>
                </button>
              </div>

            </div>

          </div>

        </div>
      )}

    </div>
  );
}
