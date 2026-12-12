import crypto from 'crypto';
import { getDb } from './connection';
import type { BusinessSettings, PortalToken } from '../types';
import type { ExtractedInvoiceData } from '../ai';

// ----------------------------------------------------
// Settings
// ----------------------------------------------------

export function getSettings(): BusinessSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  return {
    nombre_titular: map.nombre_titular || '',
    cif_titular: map.cif_titular || '',
    email_titular: map.email_titular || '',
    email_asesoria: map.email_asesoria || '',
    nombre_asesor: map.nombre_asesor || 'Asesoría / Gestoría',
    gemini_api_key: map.gemini_api_key || process.env.GEMINI_API_KEY || '',
    regimen_iva: map.regimen_iva || 'General (21%)',
    smtp_host: map.smtp_host || process.env.SMTP_HOST || '',
    smtp_port: map.smtp_port ? Number(map.smtp_port) : (process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587),
    smtp_user: map.smtp_user || process.env.SMTP_USER || '',
    smtp_pass: map.smtp_pass || process.env.SMTP_PASS || '',
    smtp_secure: map.smtp_secure === 'true' || process.env.SMTP_SECURE === 'true',
    telegram_bot_token: map.telegram_bot_token || process.env.TELEGRAM_BOT_TOKEN || '',
    telegram_chat_id: map.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || '',
    telegram_enabled: map.telegram_enabled === 'true' || process.env.TELEGRAM_ENABLED === 'true',
    imap_host: map.imap_host || process.env.IMAP_HOST || '',
    imap_port: map.imap_port ? Number(map.imap_port) : (process.env.IMAP_PORT ? Number(process.env.IMAP_PORT) : 993),
    imap_user: map.imap_user || process.env.IMAP_USER || '',
    imap_pass: map.imap_pass || process.env.IMAP_PASS || '',
    imap_secure: map.imap_secure === undefined ? true : (map.imap_secure === 'true' || process.env.IMAP_SECURE === 'true'),
    imap_folder: map.imap_folder || 'INBOX',
    imap_enabled: map.imap_enabled === 'true' || process.env.IMAP_ENABLED === 'true',
    verifactu_modo_estricto: map.verifactu_modo_estricto === 'true',
  };
}

export function saveSettings(settings: Partial<BusinessSettings>): BusinessSettings {
  const db = getDb();
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const SENSITIVE_KEYS = new Set(['gemini_api_key', 'smtp_pass', 'imap_pass', 'telegram_bot_token']);
  const ALLOWED_SETTINGS_KEYS = new Set([
    'nombre_titular', 'cif_titular', 'email_titular', 'email_asesoria', 'nombre_asesor',
    'gemini_api_key', 'regimen_iva',
    'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_secure',
    'telegram_bot_token', 'telegram_chat_id', 'telegram_enabled',
    'imap_host', 'imap_port', 'imap_user', 'imap_pass', 'imap_secure', 'imap_folder', 'imap_enabled',
    'verifactu_modo_estricto',
  ]);

  const tx = db.transaction((data: Record<string, any>) => {
    for (const [key, val] of Object.entries(data)) {
      if (!ALLOWED_SETTINGS_KEYS.has(key)) continue;
      if (val !== undefined) {
        const valStr = String(val);
        // Prevent overwriting stored secret if user submitted a masked value or empty placeholder
        if (SENSITIVE_KEYS.has(key) && (valStr.includes('•••') || valStr === '••••••••' || valStr === '')) {
          continue;
        }
        stmt.run(key, valStr);
      }
    }
  });

  tx(settings);
  return getSettings();
}

// ----------------------------------------------------
// Gestoría Portal Magic Links
// ----------------------------------------------------

export function createPortalToken(params: {
  ano: number;
  trimestre: number;
  nombre_gestor?: string;
  pin_code?: string;
  dias_validez?: number;
}): PortalToken {
  const db = getDb();
  const token = crypto.randomBytes(16).toString('hex');

  let fechaExpiracion: string | null = null;
  if (params.dias_validez && params.dias_validez > 0) {
    const exp = new Date();
    exp.setDate(exp.getDate() + params.dias_validez);
    fechaExpiracion = exp.toISOString();
  }

  const stmt = db.prepare(`
    INSERT INTO portal_tokens (token, nombre_gestor, ano, trimestre, pin_code, fecha_expiracion, activo, visitas)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0)
  `);

  const info = stmt.run(
    token,
    params.nombre_gestor?.trim() || null,
    params.ano,
    params.trimestre,
    params.pin_code?.trim() || null,
    fechaExpiracion
  );

  return db.prepare('SELECT * FROM portal_tokens WHERE id = ?').get(info.lastInsertRowid) as PortalToken;
}

export function getPortalToken(token: string): PortalToken | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM portal_tokens WHERE token = ?').get(token) as PortalToken | undefined;
}

export function getAllPortalTokens(): PortalToken[] {
  const db = getDb();
  return db.prepare('SELECT * FROM portal_tokens ORDER BY creado_en DESC').all() as PortalToken[];
}

export function revokePortalToken(token: string): boolean {
  const db = getDb();
  const res = db.prepare('UPDATE portal_tokens SET activo = 0 WHERE token = ?').run(token);
  return res.changes > 0;
}

export function deletePortalToken(id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM portal_tokens WHERE id = ?').run(id);
  return res.changes > 0;
}

export function incrementPortalTokenVisits(token: string): void {
  const db = getDb();
  db.prepare('UPDATE portal_tokens SET visitas = visitas + 1 WHERE token = ?').run(token);
}

// ----------------------------------------------------
// Inbox Processed Emails Tracking
// ----------------------------------------------------

export function getProcessedInboxUids(folder: string): Set<number> {
  const db = getDb();
  try {
    const rows = db.prepare("SELECT uid FROM processed_inbox_emails WHERE folder = ? AND status != 'error'").all(folder) as { uid: number }[];
    return new Set(rows.map((r) => r.uid));
  } catch {
    return new Set();
  }
}

export function recordProcessedInboxEmail(params: {
  folder: string;
  uid: number;
  message_id?: string;
  subject?: string;
  status: 'imported' | 'duplicate' | 'no_invoice' | 'error';
  invoices_count?: number;
}): void {
  const db = getDb();
  try {
    db.prepare(`
      INSERT INTO processed_inbox_emails (folder, uid, message_id, subject, status, invoices_count)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(folder, uid) DO UPDATE SET
        status = excluded.status,
        invoices_count = excluded.invoices_count,
        processed_at = CURRENT_TIMESTAMP
    `).run(
      params.folder,
      params.uid,
      params.message_id || null,
      params.subject || null,
      params.status,
      params.invoices_count || 0
    );
  } catch (err) {
    console.error('Error al registrar email procesado en BD:', err);
  }
}

// ----------------------------------------------------
// OCR cache (table is owned by schema.ts)
// ----------------------------------------------------

/**
 * Legacy hook: the `ocr_cache` table is created by `initSchema()`, so this is a
 * safe no-op beyond making sure the connection (and therefore schema) exists.
 */
export function initOcrCacheTable(): void {
  getDb();
}

export function getCachedOcr(fileHash: string): ExtractedInvoiceData | null {
  try {
    const db = getDb();
    const row = db.prepare('SELECT data_json FROM ocr_cache WHERE file_hash = ?').get(fileHash) as { data_json: string } | undefined;
    if (!row || !row.data_json) return null;
    return JSON.parse(row.data_json);
  } catch (err) {
    console.warn('Aviso: no se pudo recuperar del caché OCR:', err);
    return null;
  }
}

export function saveCachedOcr(fileHash: string, data: ExtractedInvoiceData): void {
  try {
    const db = getDb();
    db.prepare('INSERT OR REPLACE INTO ocr_cache (file_hash, data_json) VALUES (?, ?)').run(
      fileHash,
      JSON.stringify(data)
    );
  } catch (err) {
    console.warn('Aviso: no se pudo guardar en caché OCR:', err);
  }
}
