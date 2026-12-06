'use client';

import React, { useState, useEffect } from 'react';
import { 
  Settings as SettingsIcon, 
  Building, 
  User, 
  Mail, 
  Key, 
  Save, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles,
  ExternalLink,
  ShieldCheck,
  Eye,
  EyeOff,
  Send,
  Smartphone,
  Check,
  Inbox,
  RefreshCw,
  Tag,
  Lock,
  KeyRound,
  Users,
  UserPlus,
  Trash2
} from 'lucide-react';
import { BusinessSettings, AppUser } from '@/lib/types';

export default function SettingsPage() {
  const [formData, setFormData] = useState<BusinessSettings>({
    nombre_titular: '',
    cif_titular: '',
    email_titular: '',
    email_asesoria: '',
    nombre_asesor: '',
    gemini_api_key: '',
    regimen_iva: 'General (21%)',
    verifactu_modo_estricto: false,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const [testingImap, setTestingImap] = useState(false);
  const [imapTestResult, setImapTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [syncingImap, setSyncingImap] = useState(false);
  const [imapSyncResult, setImapSyncResult] = useState<any>(null);
  const [periodoSync, setPeriodoSync] = useState<'30_dias' | '90_dias' | 'desde_hoy' | 'no_leidos' | 'ano_actual' | 'todo'>('30_dias');
  const [detectedFolders, setDetectedFolders] = useState<string[]>([]);
  const [detectingFolders, setDetectingFolders] = useState(false);

  // Auth & Security state
  const [authData, setAuthData] = useState({
    username: '',
    isDefault: false,
    newUsername: '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [authSaving, setAuthSaving] = useState(false);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);
  const [showAuthPasswords, setShowAuthPasswords] = useState(false);

  // Multi-user state
  const [usersList, setUsersList] = useState<AppUser[]>([]);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserData, setNewUserData] = useState({ username: '', password: '' });
  const [creatingUser, setCreatingUser] = useState(false);
  const [userActionMsg, setUserActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    setSmtpTestResult(null);
    try {
      const res = await fetch('/api/settings/test-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smtp_host: formData.smtp_host,
          smtp_port: formData.smtp_port,
          smtp_user: formData.smtp_user,
          smtp_pass: formData.smtp_pass,
          smtp_secure: formData.smtp_secure,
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

  const handleDetectFolders = async () => {
    setDetectingFolders(true);
    try {
      const res = await fetch('/api/inbox/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imap_host: formData.imap_host,
          imap_port: formData.imap_port,
          imap_user: formData.imap_user,
          imap_pass: formData.imap_pass,
          imap_secure: formData.imap_secure,
        }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.folders)) {
        setDetectedFolders(data.folders);
        const match = data.folders.find((f: string) => f.toLowerCase().includes('factura'));
        if (match && (!formData.imap_folder || formData.imap_folder === 'INBOX')) {
          setFormData((prev) => ({ ...prev, imap_folder: match }));
        }
      } else {
        alert(data.message || 'Error al obtener carpetas del servidor IMAP');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setDetectingFolders(false);
    }
  };

  const handleTestImap = async () => {
    setTestingImap(true);
    setImapTestResult(null);
    try {
      const res = await fetch('/api/settings/test-imap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imap_host: formData.imap_host,
          imap_port: formData.imap_port,
          imap_user: formData.imap_user,
          imap_pass: formData.imap_pass,
          imap_secure: formData.imap_secure,
          imap_folder: formData.imap_folder,
          periodo: periodoSync,
        }),
      });
      const data = await res.json();
      setImapTestResult(data);
      if (data.success && Array.isArray(data.mailboxes)) {
        setDetectedFolders(data.mailboxes);
      }
    } catch (err: any) {
      setImapTestResult({ success: false, message: err.message });
    } finally {
      setTestingImap(false);
    }
  };

  const handleSyncImap = async () => {
    setSyncingImap(true);
    setImapSyncResult(null);
    try {
      const res = await fetch('/api/inbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imap_host: formData.imap_host,
          imap_port: formData.imap_port,
          imap_user: formData.imap_user,
          imap_pass: formData.imap_pass,
          imap_secure: formData.imap_secure,
          imap_folder: formData.imap_folder,
          periodo: periodoSync,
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
      setImapSyncResult(data);
    } catch (err: any) {
      setImapSyncResult({ success: false, errors: [err.message] });
    } finally {
      setSyncingImap(false);
    }
  };

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.settings) {
          setFormData(data.settings);
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));

    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((data) => {
        if (data.authenticated && data.user) {
          setAuthData((prev) => ({
            ...prev,
            username: data.user.username,
            newUsername: data.user.username,
            isDefault: Boolean(data.user.isDefault),
          }));
        }
      })
      .catch((err) => console.error(err));

    fetchUsers();
  }, []);

  const fetchUsers = () => {
    fetch('/api/auth/users')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.users)) {
          setUsersList(data.users);
        }
      })
      .catch((err) => console.error(err));
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    setUserActionMsg(null);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUserData),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Error al crear usuario');
      }
      setUserActionMsg({ type: 'success', text: data.message });
      setNewUserData({ username: '', password: '' });
      setShowAddUser(false);
      fetchUsers();
      setTimeout(() => setUserActionMsg(null), 4000);
    } catch (err: any) {
      setUserActionMsg({ type: 'error', text: err.message });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (usernameToDelete: string) => {
    if (!confirm(`¿Estás seguro de que deseas eliminar el acceso al usuario "${usernameToDelete}"?`)) {
      return;
    }
    setUserActionMsg(null);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameToDelete }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Error al eliminar usuario');
      }
      setUserActionMsg({ type: 'success', text: data.message });
      fetchUsers();
      setTimeout(() => setUserActionMsg(null), 4000);
    } catch (err: any) {
      setUserActionMsg({ type: 'error', text: err.message });
    }
  };

  const handleAuthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setAuthData((prev) => ({ ...prev, [name]: value }));
  };

  const handleUpdateAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSaving(true);
    setAuthSuccessMsg(null);
    setAuthErrorMsg(null);

    if (!authData.currentPassword) {
      setAuthErrorMsg('Debes introducir tu contraseña actual para confirmar el cambio.');
      setAuthSaving(false);
      return;
    }

    if (authData.newPassword && authData.newPassword.length < 4) {
      setAuthErrorMsg('La nueva contraseña debe tener al menos 4 caracteres.');
      setAuthSaving(false);
      return;
    }

    if (authData.newPassword && authData.newPassword !== authData.confirmPassword) {
      setAuthErrorMsg('La nueva contraseña y su confirmación no coinciden.');
      setAuthSaving(false);
      return;
    }

    try {
      const res = await fetch('/api/auth/change-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: authData.currentPassword,
          new_username: authData.newUsername.trim(),
          new_password: authData.newPassword || undefined,
          confirm_password: authData.confirmPassword || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Error al actualizar credenciales');
      }

      setAuthSuccessMsg('¡Credenciales de acceso actualizadas correctamente!');
      setAuthData((prev) => ({
        ...prev,
        username: data.username || prev.newUsername,
        isDefault: false,
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      }));
      setTimeout(() => setAuthSuccessMsg(null), 4000);
    } catch (err: any) {
      setAuthErrorMsg(err.message);
    } finally {
      setAuthSaving(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const target = e.target as HTMLInputElement;
    const { name, value, type } = target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? target.checked : value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Error al guardar configuración');
      setSuccessMsg('¡Configuración guardada correctamente!');
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400">
        <div className="w-8 h-8 border-2 border-sky-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-sm">Cargando perfil...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      
      {/* Header */}
      <div>
        <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
          <SettingsIcon className="w-7 h-7 text-sky-600" />
          <span>Configuración del Negocio y Asesoría</span>
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Configura tus datos fiscales para que la IA clasifique automáticamente tus facturas y personalice los informes trimestrales.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        
        {successMsg && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="font-semibold">{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Section 1: Datos del Titular / Empresa */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Building className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Tus Datos Fiscales (Autónomo o Empresa)</h2>
              <p className="text-xs text-slate-500">
                Tu CIF se usa para detectar si una factura es de venta (si eres emisor) o de gasto (si eres receptor).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nombre o Razón Social</label>
              <input
                type="text"
                name="nombre_titular"
                placeholder="Ej. Juan Pérez García o Mi Empresa S.L."
                value={formData.nombre_titular}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">NIF / CIF Titular</label>
              <input
                type="text"
                name="cif_titular"
                placeholder="Ej. 12345678Z o B87654321"
                value={formData.cif_titular}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tu Correo Electrónico</label>
              <input
                type="email"
                name="email_titular"
                placeholder="juan@empresa.com"
                value={formData.email_titular}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Régimen de IVA Predominante</label>
              <select
                name="regimen_iva"
                value={formData.regimen_iva}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              >
                <option value="General (21%)">Régimen General (21%, 10%, 4%)</option>
                <option value="Recargo de Equivalencia">Recargo de Equivalencia (Comercio Minorista)</option>
                <option value="Exento (Médico / Formación)">Exento de IVA (Educación, Sanidad)</option>
                <option value="Criterio de Caja">Criterio de Caja</option>
              </select>
            </div>

            <div className="sm:col-span-2 pt-3 border-t border-slate-100 flex items-start gap-3">
              <input
                type="checkbox"
                id="verifactu_modo_estricto"
                name="verifactu_modo_estricto"
                checked={!!formData.verifactu_modo_estricto}
                onChange={handleChange}
                className="mt-0.5 w-4 h-4 rounded text-sky-600 focus:ring-sky-500 border-slate-300 cursor-pointer"
              />
              <label htmlFor="verifactu_modo_estricto" className="cursor-pointer select-none">
                <span className="block text-xs font-bold text-slate-900">
                  Modo Estricto VeriFactu (Inmutabilidad Absoluta RD 1007/2023)
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  Desactivado por defecto. Mientras la normativa VeriFactu no sea obligatoria para autónomos y pymes, mantenerlo desactivado te permite corregir o eliminar facturas emitidas sin necesidad de emitir facturas rectificativas, manteniendo el sellado criptográfico automático y el cálculo de la cadena.
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Section 2: Datos de la Asesoría */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Datos de Contacto de tu Asesor / Gestoría</h2>
              <p className="text-xs text-slate-500">
                Se utiliza para preparar los correos automáticos y el destinatario del paquete trimestral.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nombre del Asesor o Despacho</label>
              <input
                type="text"
                name="nombre_asesor"
                placeholder="Ej. Asesoría Fiscal Gómez & Asociados"
                value={formData.nombre_asesor}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email de la Asesoría</label>
              <input
                type="email"
                name="email_asesoria"
                placeholder="fiscal@asesoriagomez.es"
                value={formData.email_asesoria}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Configuración de Envío por Email (SMTP) */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Envío Automático de Facturas por Correo (SMTP)</h2>
                <p className="text-xs text-slate-500">
                  Permite mandar el paquete trimestral en ZIP directamente al email de tu gestor con 1 solo clic.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={testingSmtp || !formData.smtp_host || !formData.smtp_user}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 transition-colors disabled:opacity-50"
            >
              <span>{testingSmtp ? 'Probando conexión...' : 'Probar Conexión SMTP'}</span>
            </button>
          </div>

          {smtpTestResult && (
            <div className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
              smtpTestResult.success ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}>
              {smtpTestResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />}
              <span>{smtpTestResult.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Servidor SMTP Host</label>
              <input
                type="text"
                name="smtp_host"
                placeholder="smtp.gmail.com / mail.tudominio.es"
                value={formData.smtp_host || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Puerto</label>
              <input
                type="number"
                name="smtp_port"
                placeholder="587 o 465"
                value={formData.smtp_port || 587}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Usuario / Email Remitente</label>
              <input
                type="text"
                name="smtp_user"
                placeholder="tu-correo@gmail.com"
                value={formData.smtp_user || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Contraseña / App Password</label>
              <input
                type="password"
                name="smtp_pass"
                placeholder="••••••••••••"
                value={formData.smtp_pass || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>
          
          <p className="text-[11px] text-slate-400">
            Tip: Si usas Gmail, genera una <em>Contraseña de Aplicación</em> en tu cuenta de Google (Seguridad &gt; Verificación en dos pasos &gt; Contraseñas de aplicaciones).
          </p>
        </div>

        {/* Section 3.5: Ingesta Automática por Email (Buzón IMAP - Opción 2) */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-teal-50 text-teal-600">
                <Inbox className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Buzón de Ingesta por Email (IMAP)</h2>
                <p className="text-xs text-slate-500">
                  Escanea tu buzón de correo en busca de PDFs de proveedores (Amazon, Google, Luz, etc.) y los procesa con IA automáticamente.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={periodoSync}
                onChange={(e: any) => setPeriodoSync(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                <option value="desde_hoy">⚡ Solo hoy (Nuevas)</option>
                <option value="no_leidos">📬 Solo no leídos</option>
                <option value="30_dias">📅 Últimos 30 días</option>
                <option value="90_dias">📊 Últimos 90 días (1T)</option>
                <option value="ano_actual">📆 Todo el año 2026</option>
                <option value="todo">🗂️ Histórico completo</option>
              </select>

              <button
                type="button"
                onClick={handleTestImap}
                disabled={testingImap || !formData.imap_host || !formData.imap_user}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 transition-colors disabled:opacity-50"
              >
                <span>{testingImap ? 'Probando...' : 'Probar IMAP'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncImap}
                disabled={syncingImap || !formData.imap_host || !formData.imap_user}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-teal-600 text-white hover:bg-teal-700 shadow-sm transition-all disabled:opacity-50 active:scale-95"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingImap ? 'animate-spin' : ''}`} />
                <span>{syncingImap ? 'Sincronizando...' : 'Escanear Ahora'}</span>
              </button>
            </div>
          </div>

          {imapTestResult && (
            <div className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
              imapTestResult.success ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}>
              {imapTestResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />}
              <span>{imapTestResult.message}</span>
            </div>
          )}

          {imapSyncResult && (
            <div className={`p-3.5 rounded-xl text-xs border ${
              imapSyncResult.success ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
            }`}>
              <div className="font-bold flex items-center gap-1.5 mb-1">
                {imapSyncResult.success ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
                <span>
                  {imapSyncResult.success
                    ? `¡Sincronización completada! ${imapSyncResult.invoicesCreated?.length || 0} facturas nuevas procesadas por Gemini y archivadas.`
                    : 'Error durante la sincronización.'}
                </span>
              </div>
              <p className="text-[11px] opacity-90">
                Emails analizados: {imapSyncResult.scannedEmails || 0} | Duplicados omitidos: {imapSyncResult.duplicatesSkipped || 0}
              </p>
              {imapSyncResult.errors?.length > 0 && (
                <div className="mt-1 text-[10px] text-rose-700">
                  {imapSyncResult.errors.slice(0, 3).map((err: string, i: number) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Servidor IMAP Host</label>
              <input
                type="text"
                name="imap_host"
                placeholder="imap.gmail.com / imap.mail.me.com"
                value={formData.imap_host || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Puerto</label>
              <input
                type="number"
                name="imap_port"
                placeholder="993"
                value={formData.imap_port || 993}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-teal-600" />
                  <span>Etiqueta o Carpeta de Facturas en el Correo</span>
                </label>
                <button
                  type="button"
                  onClick={handleDetectFolders}
                  disabled={detectingFolders || !formData.imap_host || !formData.imap_user || !formData.imap_pass}
                  className="text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  title="Conectar a tu correo y listar todas las etiquetas disponibles"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${detectingFolders ? 'animate-spin' : ''}`} />
                  <span>{detectingFolders ? 'Consultando etiquetas...' : 'Detectar etiquetas de mi correo'}</span>
                </button>
              </div>

              <div className="relative">
                <input
                  type="text"
                  name="imap_folder"
                  placeholder="Facturas (o INBOX)"
                  value={formData.imap_folder || 'Facturas'}
                  onChange={handleChange}
                  list="detected-folders-settings"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <datalist id="detected-folders-settings">
                  {detectedFolders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>

              {detectedFolders.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-semibold text-slate-500">Etiquetas detectadas:</span>
                  {detectedFolders.slice(0, 8).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, imap_folder: f }))}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono transition-colors ${
                        formData.imap_folder === f
                          ? 'bg-teal-600 text-white font-bold shadow-xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-slate-500 leading-relaxed bg-teal-50/70 p-3 rounded-xl border border-teal-100/80">
                💡 <strong>Consejo para Gmail:</strong> En lugar de revisar miles de correos en la bandeja de entrada, crea una etiqueta llamada <strong>Facturas</strong> en Gmail y aplícala a tus facturas (o crea un filtro automático). Al poner aquí <strong>Facturas</strong>, la webapp solo revisará esa etiqueta en cuestión de segundos.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Usuario / Email</label>
              <input
                type="text"
                name="imap_user"
                placeholder="tu-correo@gmail.com"
                value={formData.imap_user || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Contraseña / App Password</label>
              <input
                type="password"
                name="imap_pass"
                placeholder="••••••••••••"
                value={formData.imap_pass || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 4: Almacenamiento y Unraid */}
        <div className="bg-slate-50 rounded-3xl p-6 border border-slate-200 text-xs text-slate-600 space-y-2">
          <span className="font-bold text-slate-800 uppercase tracking-wider block">📁 Ubicación de Almacenamiento Físico (Opción A)</span>
          <p>
            Tus facturas se organizan automáticamente en carpetas en: <code className="bg-white px-2 py-0.5 rounded border border-slate-300 font-mono text-slate-800">./storage/[Año]/[Trimestre]T/[Emitidas|Recibidas]/[Empresa]/</code>
          </p>
          <p className="text-[11px] text-slate-500">
            En el servidor Unraid, esta carpeta se mapeará directamente a tu Share <code className="bg-white px-1.5 py-0.5 rounded border font-mono">/mnt/user/facturas</code> para tener acceso instantáneo desde Finder por SMB.
          </p>
        </div>

        {/* Section 5: Google Gemini IA API Key */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Extracción con Inteligencia Artificial (Gemini 3.8 Flash)</h2>
                <p className="text-xs text-slate-500">
                  Permite auto-rellenar facturas y tickets en segundos al arrastrar un PDF o foto.
                </p>
              </div>
            </div>

            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-sky-600 hover:text-sky-800 font-bold inline-flex items-center gap-1"
            >
              Obtener clave gratis <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Google Gemini API Key</label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                name="gemini_api_key"
                placeholder="AIzaSy..."
                value={formData.gemini_api_key || ''}
                onChange={handleChange}
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              Tu clave se almacena en local de forma privada en tu base de datos SQLite.
            </p>
          </div>
        </div>

        {/* Section 6: Bot de Telegram para Ingesta Móvil (Opción 5) */}
        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Bot de Telegram (Ingesta Móvil de Tickets)</h2>
                <p className="text-xs text-slate-500">
                  Envía fotos de tickets o facturas en PDF por Telegram desde tu smartphone para archivarlos y procesarlos al instante.
                </p>
              </div>
            </div>

            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-sky-100 text-sky-800">
              Opción 5 Activa
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Telegram Bot Token (BotFather)</label>
              <input
                type="password"
                name="telegram_bot_token"
                placeholder="123456789:ABCdefGHIjklMNOpqrs..."
                value={formData.telegram_bot_token || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tu Chat ID de Telegram (Opcional)</label>
              <input
                type="text"
                name="telegram_chat_id"
                placeholder="Ej. 123456789 (Deja vacío para permitir tu cuenta)"
                value={formData.telegram_chat_id || ''}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Tutorial Box */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-600 space-y-2">
            <span className="font-bold text-slate-800 uppercase tracking-wider block flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-sky-600" />
              Cómo vincular tu bot en 2 minutos:
            </span>
            <ol className="list-decimal list-inside space-y-1 text-slate-600">
              <li>Abre Telegram y busca <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="text-sky-600 font-bold underline">@BotFather</a>.</li>
              <li>Envía <code className="bg-white px-1.5 py-0.5 rounded border font-mono">/newbot</code>, dale un nombre y copia el <b>Token HTTP API</b> que te dé.</li>
              <li>Pega el token arriba y haz clic en <i>Guardar Toda la Configuración</i>.</li>
              <li>Para que Telegram envíe las fotos a tu app, el webhook se conecta a: <code className="bg-white px-1.5 py-0.5 rounded border font-mono text-slate-800">/api/telegram/webhook</code>.</li>
            </ol>
          </div>
        </div>

        {/* Submit Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-700 text-white shadow-lg shadow-sky-600/30 active:scale-95 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Guardando...' : 'Guardar Toda la Configuración'}</span>
          </button>
        </div>

      </form>

      {/* Section: Seguridad y Control de Acceso */}
      <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Seguridad y Control de Acceso Multi-Usuario</h2>
              <p className="text-xs text-slate-500">
                Gestiona los usuarios autorizados para acceder al panel principal y modificar facturas.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Sesión iniciada como:</span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-800 border border-sky-200">
              <User className="w-3 h-3 text-sky-600" />
              {authData.username || 'admin'}
            </span>
          </div>
        </div>

        {/* Global User Action Messages */}
        {userActionMsg && (
          <div className={`p-4 rounded-2xl text-xs flex items-center gap-2 border ${
            userActionMsg.type === 'success' 
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}>
            {userActionMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-semibold">{userActionMsg.text}</span>
          </div>
        )}

        {/* Sub-section 1: Listado de Usuarios Activos */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-bold text-slate-800">Usuarios con Acceso ({usersList.length})</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUser(!showAddUser)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-sky-600" />
              <span>{showAddUser ? 'Cancelar' : 'Añadir Usuario'}</span>
            </button>
          </div>

          {/* Form to Add New User */}
          {showAddUser && (
            <form onSubmit={handleCreateUser} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 animate-in fade-in duration-200">
              <div className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-sky-600" />
                <span>Crear Nuevo Usuario</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Nombre de Usuario</label>
                  <input
                    type="text"
                    required
                    value={newUserData.username}
                    onChange={(e) => setNewUserData((prev) => ({ ...prev, username: e.target.value }))}
                    placeholder="Ej. Gemma"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Contraseña</label>
                  <input
                    type="password"
                    required
                    value={newUserData.password}
                    onChange={(e) => setNewUserData((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="Mínimo 4 caracteres"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddUser(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-200 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition-all disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{creatingUser ? 'Creando...' : 'Crear Usuario'}</span>
                </button>
              </div>
            </form>
          )}

          {/* User Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {usersList.map((u) => {
              const isCurrentUser = u.username.toLowerCase() === (authData.username || '').toLowerCase();
              return (
                <div key={u.id} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs uppercase ${
                      isCurrentUser ? 'bg-sky-600 text-white shadow-sm' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {u.username.substring(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-slate-800 truncate">{u.username}</span>
                        {isCurrentUser && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800">
                            Tú
                          </span>
                        )}
                        {u.is_default && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                            Default
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 block truncate">
                        ID #{u.id} &bull; v{u.token_version}
                      </span>
                    </div>
                  </div>

                  {!isCurrentUser && usersList.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteUser(u.username)}
                      title={`Eliminar usuario ${u.username}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Sub-section 2: Cambiar Clave de tu Usuario */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-800">Modificar Credenciales de tu Usuario ({authData.username})</h3>
          </div>

          {authData.isDefault && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Contraseña predeterminada en uso</p>
                <p className="mt-0.5 text-amber-800">
                  Actualmente estás utilizando las credenciales iniciales (<code className="font-mono font-bold">admin</code> / <code className="font-mono font-bold">admin</code>). Por seguridad, te recomendamos cambiar la contraseña a continuación.
                </p>
              </div>
            </div>
          )}

          {authSuccessMsg && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">{authSuccessMsg}</span>
            </div>
          )}

          {authErrorMsg && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{authErrorMsg}</span>
            </div>
          )}

          <form onSubmit={handleUpdateAuth} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nombre de Usuario</label>
                <input
                  type="text"
                  name="newUsername"
                  value={authData.newUsername}
                  onChange={handleAuthChange}
                  placeholder="Ej. admin o tu nombre"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400 mt-1">El nombre que usarás en la pantalla de inicio de sesión.</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                  <span>Contraseña Actual (Requerida)</span>
                  <button
                    type="button"
                    onClick={() => setShowAuthPasswords(!showAuthPasswords)}
                    className="text-[11px] text-slate-400 hover:text-slate-600 flex items-center gap-1 font-normal cursor-pointer"
                  >
                    {showAuthPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showAuthPasswords ? 'Ocultar' : 'Mostrar'}</span>
                  </button>
                </label>
                <input
                  type={showAuthPasswords ? 'text' : 'password'}
                  name="currentPassword"
                  value={authData.currentPassword}
                  onChange={handleAuthChange}
                  placeholder="Introduce tu contraseña actual"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400 mt-1">Por defecto al instalar es <code>admin</code>.</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nueva Contraseña (Opcional si solo cambias usuario)</label>
                <input
                  type={showAuthPasswords ? 'text' : 'password'}
                  name="newPassword"
                  value={authData.newPassword}
                  onChange={handleAuthChange}
                  placeholder="Mínimo 4 caracteres (opcional)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Confirmar Nueva Contraseña</label>
                <input
                  type={showAuthPasswords ? 'text' : 'password'}
                  name="confirmPassword"
                  value={authData.confirmPassword}
                  onChange={handleAuthChange}
                  placeholder="Repite la nueva contraseña"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={authSaving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition-all disabled:opacity-50 active:scale-95"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{authSaving ? 'Actualizando...' : 'Guardar Credenciales de Acceso'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

    </div>
  );
}
