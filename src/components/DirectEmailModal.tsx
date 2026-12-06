'use client';

import React, { useState, useEffect } from 'react';
import { 
  Send, 
  X, 
  Mail, 
  Archive, 
  FileSpreadsheet, 
  Receipt, 
  CheckCheck, 
  Settings as SettingsIcon, 
  ChevronUp, 
  ChevronDown, 
  CheckCircle2, 
  RefreshCw,
  Clock,
  AlertCircle
} from 'lucide-react';
import { BusinessSettings, Invoice, QuarterStats } from '@/lib/types';

interface DirectEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: BusinessSettings | null;
  ano?: number;
  trimestre?: number;
  invoices?: Invoice[];
  stats?: QuarterStats | null;
  onSuccess?: (result: { message: string; reportedCount: number; to: string }) => void;
}

export default function DirectEmailModal({
  isOpen,
  onClose,
  settings,
  ano = new Date().getFullYear(),
  trimestre = 0,
  invoices,
  stats,
  onSuccess,
}: DirectEmailModalProps) {
  const isCustomSelection = Array.isArray(invoices) && invoices.length > 0;

  // Selected invoices counts and sums
  const emitidas = isCustomSelection ? invoices!.filter((i) => i.tipo === 'emitida') : [];
  const recibidas = isCustomSelection ? invoices!.filter((i) => i.tipo === 'recibida') : [];
  const countTotal = isCustomSelection ? invoices!.length : ((stats?.num_emitidas || 0) + (stats?.num_recibidas || 0));
  const countEmitidas = isCustomSelection ? emitidas.length : (stats?.num_emitidas || 0);
  const countRecibidas = isCustomSelection ? recibidas.length : (stats?.num_recibidas || 0);
  const countPendientes = isCustomSelection ? invoices!.filter((i) => !i.informada_asesoria).length : (stats?.num_pendientes || 0);
  const countEnviadas = isCustomSelection ? invoices!.filter((i) => i.informada_asesoria === 1).length : (stats?.num_informadas || 0);

  const totalBase = isCustomSelection 
    ? invoices!.reduce((acc, i) => acc + (Number(i.base_imponible) || 0), 0)
    : ((stats?.total_ingresos_base || 0) + (stats?.total_gastos_base || 0));

  const totalIva = isCustomSelection 
    ? invoices!.reduce((acc, i) => acc + (Number(i.cuota_iva) || 0), 0)
    : ((stats?.total_ingresos_iva || 0) + (stats?.total_gastos_iva || 0));

  const totalFacturado = isCustomSelection 
    ? invoices!.reduce((acc, i) => acc + (Number(i.total) || 0), 0)
    : ((stats?.total_ingresos_total || 0) + (stats?.total_gastos_total || 0));

  // Form State
  const [destEmail, setDestEmail] = useState('');
  const [sendCopyMe, setSendCopyMe] = useState(true);
  const [markAsReported, setMarkAsReported] = useState(true);
  const [emailSubjectInput, setEmailSubjectInput] = useState('');
  const [emailBodyInput, setEmailBodyInput] = useState('');
  const [showSmtpConfig, setShowSmtpConfig] = useState(false);
  const [showBodyPreview, setShowBodyPreview] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // SMTP Settings
  const [smtpHostInput, setSmtpHostInput] = useState('');
  const [smtpPortInput, setSmtpPortInput] = useState<number>(465);
  const [smtpUserInput, setSmtpUserInput] = useState('');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Initialize modal data
  useEffect(() => {
    if (!isOpen) return;

    setDestEmail(settings?.email_asesoria || '');
    setSmtpHostInput(settings?.smtp_host || (settings?.email_titular?.includes('@gmail.com') ? 'smtp.gmail.com' : ''));
    setSmtpPortInput(Number(settings?.smtp_port) || 465);
    setSmtpUserInput(settings?.smtp_user || settings?.email_titular || '');
    setSmtpPassInput(settings?.smtp_pass || '');
    setSmtpTestResult(null);
    setSendError(null);

    // Expand SMTP automatically if not set
    if (!settings?.smtp_host || !settings?.smtp_pass) {
      setShowSmtpConfig(true);
    } else {
      setShowSmtpConfig(false);
    }

    // Prepare default subject & body
    const periodoLabel = isCustomSelection
      ? `Selección Personalizada (${countTotal} facturas)`
      : trimestre > 0 ? `Trimestre ${trimestre} (T${trimestre}) de ${ano}` : `Ejercicio Completo ${ano}`;

    const defaultSubject = isCustomSelection
      ? `Facturas seleccionadas (${countTotal} facturas: ${countPendientes} nuevas, ${countEnviadas} reenviadas) - ${settings?.nombre_titular || 'Autónomo'}`
      : `Facturas y Cierre Fiscal ${periodoLabel} - ${settings?.nombre_titular || 'Autónomo'}`;

    setEmailSubjectInput(defaultSubject);

    const defaultBody = `Estimado/a ${settings?.nombre_asesor || 'Asesoría'},

Te adjunto las facturas y justificantes contables correspondientes a: ${periodoLabel}.

RESUMEN DEL ENVÍO:
---------------------------------------------
- Total facturas incluidas: ${countTotal}
  * Facturas Emitidas (Ingresos): ${countEmitidas}
  * Facturas Recibidas (Gastos): ${countRecibidas}
  * Estado de control: ${countPendientes} facturas pendientes enviadas por 1ª vez, ${countEnviadas} ya enviadas con anterioridad
- Base Imponible Total: ${totalBase.toFixed(2)} €
- Cuota IVA Total: ${totalIva.toFixed(2)} €
- Total Documentos: ${totalFacturado.toFixed(2)} €
---------------------------------------------

En el paquete adjunto ZIP encontrarás:
- El Libro de Registro de Facturas en Excel oficial (.xlsx) con hojas completas de Ingresos, Gastos y Resumen Fiscal.
- Carpeta 'ContaSOL/': Ficheros nativos 'IVR.xlsx' (Ventas) e 'IVS.xlsx' (Gastos) con estructura normalizada para importación directa en ContaSOL (Software DELSOL).
- Carpetas '01_Facturas_Emitidas_Ingresos/' y '02_Facturas_Recibidas_Gastos/': Con todos los justificantes en PDF originales ordenados y renombrados (Fecha_CIF_Numero_Proveedor.pdf).

Quedo a tu disposición ante cualquier duda o requerimiento.

Atentamente,
${settings?.nombre_titular || 'El Titular'}
${settings?.cif_titular ? `NIF/CIF: ${settings.cif_titular}` : ''}`;

    setEmailBodyInput(defaultBody);
  }, [isOpen, settings, ano, trimestre, invoices, stats]);

  if (!isOpen) return null;

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    setSmtpTestResult(null);
    try {
      const res = await fetch('/api/settings/test-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smtp_host: smtpHostInput,
          smtp_port: smtpPortInput,
          smtp_user: smtpUserInput,
          smtp_pass: smtpPassInput,
          smtp_secure: smtpPortInput === 465,
        }),
      });
      const data = await res.json();
      setSmtpTestResult(data);
    } catch (err: any) {
      setSmtpTestResult({ success: false, message: err.message });
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleSendEmail = async () => {
    if (!destEmail.trim()) {
      setSendError('Por favor, indica la dirección de correo electrónico de la asesoría.');
      return;
    }

    setSendingEmail(true);
    setSendError(null);

    try {
      const payload: any = {
        ano,
        trimestre,
        to: destEmail.trim(),
        customSubject: emailSubjectInput,
        customBody: emailBodyInput,
        markAsReported,
        sendCopy: sendCopyMe,
      };

      if (isCustomSelection) {
        payload.invoiceIds = invoices!.map((i) => i.id);
      }

      if (smtpHostInput && smtpUserInput) {
        payload.smtp_host = smtpHostInput;
        payload.smtp_port = smtpPortInput;
        payload.smtp_user = smtpUserInput;
        if (smtpPassInput) payload.smtp_pass = smtpPassInput;
      }

      const res = await fetch('/api/export/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Error al enviar el correo.');
      }

      if (onSuccess) {
        onSuccess(data);
      }
      onClose();
    } catch (err: any) {
      setSendError(err.message || 'Error inesperado al enviar el correo.');
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto space-y-5 relative">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-600">
              <Send className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">
                {isCustomSelection ? 'Enviar Facturas Seleccionadas a tu Asesoría' : 'Enviar Cierre Fiscal a tu Asesoría'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                <span>
                  {isCustomSelection ? `Selección manual: ${countTotal} facturas` : (trimestre > 0 ? `Trimestre ${trimestre} (T${trimestre})` : 'Ejercicio Completo')} {ano}
                </span>
                {isCustomSelection && (
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px]">
                      <Clock className="w-2.5 h-2.5" />
                      {countPendientes} pendientes
                    </span>
                    {countEnviadas > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {countEnviadas} ya enviadas
                      </span>
                    )}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error notification */}
        {sendError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            <strong>Error:</strong> {sendError}
          </div>
        )}

        {/* Email Destination Input */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Correo Electrónico de la Asesoría (Destinatario)
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={destEmail}
                onChange={(e) => setDestEmail(e.target.value)}
                placeholder="ej. gestoria@ejemplo.com o asesor@callejon.es"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                autoFocus={!destEmail}
              />
            </div>
            {settings?.nombre_asesor && (
              <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                <span>Asesoría registrada:</span>
                <strong className="text-slate-700">{settings.nombre_asesor}</strong>
              </p>
            )}
          </div>

          {/* Options checkboxes */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-600">
              <input
                type="checkbox"
                checked={sendCopyMe}
                onChange={(e) => setSendCopyMe(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
              />
              <span>
                Enviar una copia de resguardo (CC) a mi correo {settings?.email_titular ? `(${settings.email_titular})` : ''}
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-600">
              <input
                type="checkbox"
                checked={markAsReported}
                onChange={(e) => setMarkAsReported(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
              />
              <span>
                Marcar automáticamente {isCustomSelection ? `las ${countTotal} facturas seleccionadas` : 'todas las facturas del periodo'} como <strong>&quot;Ya informadas / Enviadas&quot;</strong> tras el envío exitoso.
              </span>
            </label>
          </div>
        </div>

        {/* Attachment preview badge */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Archivos adjuntos que se generarán y enviarán automáticamente:
          </span>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-100 text-sky-900 font-bold">
              <Archive className="w-3.5 h-3.5 text-sky-600" />
              <span>Paquete ZIP ({countTotal} facturas)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 font-bold">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Libro Excel Oficial (5 hojas)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-bold">
              <Receipt className="w-3.5 h-3.5 text-amber-600" />
              <span>ContaSOL IVR/IVS</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-100 text-purple-900 font-bold">
              <CheckCheck className="w-3.5 h-3.5 text-purple-600" />
              <span>{countTotal} PDFs ordenados</span>
            </span>
          </div>
        </div>

        {/* Outgoing Mail Configuration (SMTP) */}
        <div className="p-4 rounded-2xl border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <SettingsIcon className="w-4 h-4 text-slate-500" />
              <span>Conexión de Correo Saliente (SMTP)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSmtpConfig(!showSmtpConfig)}
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-1 cursor-pointer"
            >
              <span>{showSmtpConfig ? 'Ocultar ajustes' : (settings?.smtp_host && settings?.smtp_pass ? 'Modificar correo saliente' : 'Configurar mi correo')}</span>
              {showSmtpConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {settings?.smtp_host && settings?.smtp_pass && !showSmtpConfig ? (
            <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-xl border border-emerald-100">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Listo para enviar desde <strong>{settings.smtp_user}</strong> ({settings.smtp_host})</span>
            </div>
          ) : null}

          {showSmtpConfig && (
            <div className="space-y-3 pt-2 text-xs border-t border-slate-100">
              <p className="text-slate-500 leading-relaxed">
                Para que la webapp envíe correos directamente sin abrir tu cliente local, conecta tu cuenta de correo:
              </p>
              
              {smtpUserInput?.includes('@gmail.com') && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                  <p className="font-bold">Para cuentas de Gmail ({smtpUserInput}):</p>
                  <p className="text-[11px] leading-relaxed">
                    Google requiere una <strong>Contraseña de Aplicación de 16 letras</strong> (no tu contraseña normal).
                    Puedes generarla en 1 clic en:
                    <a
                      href="https://myaccount.google.com/apppasswords"
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold underline text-amber-950 block mt-0.5"
                    >
                      myaccount.google.com/apppasswords ↗
                    </a>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Servidor SMTP</label>
                  <input
                    type="text"
                    value={smtpHostInput}
                    onChange={(e) => setSmtpHostInput(e.target.value)}
                    placeholder="smtp.gmail.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Puerto</label>
                  <input
                    type="number"
                    value={smtpPortInput}
                    onChange={(e) => setSmtpPortInput(Number(e.target.value))}
                    placeholder="465 o 587"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Usuario / Email emisor</label>
                  <input
                    type="text"
                    value={smtpUserInput}
                    onChange={(e) => setSmtpUserInput(e.target.value)}
                    placeholder="tu-correo@gmail.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Contraseña o Contraseña de Aplicación</label>
                  <input
                    type="password"
                    value={smtpPassInput}
                    onChange={(e) => setSmtpPassInput(e.target.value)}
                    placeholder="••••••••••••••••"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleTestSmtp}
                  disabled={testingSmtp || !smtpHostInput || !smtpUserInput || !smtpPassInput}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingSmtp ? 'animate-spin' : ''}`} />
                  <span>{testingSmtp ? 'Comprobando...' : 'Probar conexión'}</span>
                </button>
                {smtpTestResult && (
                  <span className={`text-[11px] font-bold ${smtpTestResult.success ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {smtpTestResult.message}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Message Body Dropdown Preview */}
        <div className="border border-slate-200 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBodyPreview(!showBodyPreview)}
            className="w-full px-4 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <span>Personalizar asunto y cuerpo del mensaje</span>
            {showBodyPreview ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
          </button>
          {showBodyPreview && (
            <div className="p-4 bg-white border-t border-slate-100 space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Asunto del correo</label>
                <input
                  type="text"
                  value={emailSubjectInput}
                  onChange={(e) => setEmailSubjectInput(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Cuerpo del mensaje</label>
                <textarea
                  rows={8}
                  value={emailBodyInput}
                  onChange={(e) => setEmailBodyInput(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>
          )}
        </div>

        {/* Bottom Error Notification if present */}
        {sendError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{sendError}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={sendingEmail}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSendEmail}
            disabled={sendingEmail || !destEmail.trim()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25 active:scale-98 transition-all disabled:opacity-50 cursor-pointer"
          >
            <Send className={`w-4 h-4 ${sendingEmail ? 'animate-bounce' : ''}`} />
            <span>{sendingEmail ? 'Generando paquete y enviando...' : isCustomSelection ? `Enviar ${countTotal} Facturas por Email` : 'Enviar Todo por Email Ahora'}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
