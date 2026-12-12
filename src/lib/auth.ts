import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from './db';
import { createSessionToken, verifySessionToken, AUTH_COOKIE_NAME } from './auth-token';
import type { AppUser } from './types';
import { getPortalToken } from './db/config';
import { checkRateLimit, consumeRateLimit, resetRateLimit } from './rate-limit';

export { createSessionToken, verifySessionToken, AUTH_COOKIE_NAME };

const DEFAULT_USERNAME = process.env.ADMIN_INITIAL_USERNAME || 'admin';
const DEFAULT_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || '';

const PBKDF2_ITERATIONS = 210000;
const PBKDF2_PREFIX = 'pbkdf2_210000$';
const MIN_PASSWORD_LENGTH = 10;

export function logSecurityEvent(event: string, details: Record<string, unknown> = {}): void {
  console.warn(JSON.stringify({ ts: new Date().toISOString(), level: 'SECURITY', event, ...details }));
}

export function safeErrorMessage(err: unknown, fallback: string = 'Error interno del servidor.'): string {
  if (process.env.NODE_ENV === 'production') {
    return fallback;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(password, s, PBKDF2_ITERATIONS, 64, 'sha512').toString('hex');
  return { hash: `${PBKDF2_PREFIX}${derived}`, salt: s };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  try {
    const isModern = storedHash.startsWith(PBKDF2_PREFIX);
    const iterations = isModern ? PBKDF2_ITERATIONS : 10000;
    const expectedHex = isModern ? storedHash.slice(PBKDF2_PREFIX.length) : storedHash;
    const result = crypto.pbkdf2Sync(password, salt, iterations, 64, 'sha512').toString('hex');
    return crypto.timingSafeEqual(Buffer.from(result, 'hex'), Buffer.from(expectedHex, 'hex'));
  } catch {
    return false;
  }
}

export function initAuthInDb(): void {
  const db = getDb();

  // 1. Create multi-user table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      token_version INTEGER DEFAULT 1,
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
  `);

  // 2. Check if users table is populated; if not, migrate from settings or create default
  const userCount = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
  if (userCount.c === 0) {
    const legacyUserRow = db.prepare("SELECT value FROM settings WHERE key = 'auth_username'").get() as { value: string } | undefined;
    if (legacyUserRow && legacyUserRow.value) {
      const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('auth_username', 'auth_password_hash', 'auth_password_salt', 'auth_is_default', 'auth_token_version')").all() as { key: string; value: string }[];
      const map: Record<string, string> = {};
      for (const r of rows) map[r.key] = r.value;

      const username = map.auth_username || DEFAULT_USERNAME;
      const hash = map.auth_password_hash || '';
      const salt = map.auth_password_salt || '';
      const isDefault = map.auth_is_default === '1' ? 1 : 0;
      const version = parseInt(map.auth_token_version || '1', 10) || 1;

      if (hash && salt) {
        db.prepare("INSERT OR IGNORE INTO users (username, password_hash, password_salt, is_default, token_version) VALUES (?, ?, ?, ?, ?)").run(
          username, hash, salt, isDefault, version
        );
      } else {
        const initPass = DEFAULT_PASSWORD || crypto.randomBytes(12).toString('base64url');
        if (!DEFAULT_PASSWORD) {
          console.warn(`[SEGURIDAD] Usuario inicial '${DEFAULT_USERNAME}' creado con contraseña temporal generada: ${initPass}`);
        }
        const def = hashPassword(initPass);
        db.prepare("INSERT OR IGNORE INTO users (username, password_hash, password_salt, is_default, token_version) VALUES (?, ?, ?, 1, 1)").run(
          DEFAULT_USERNAME, def.hash, def.salt
        );
      }
    } else {
      const initPass = DEFAULT_PASSWORD || crypto.randomBytes(12).toString('base64url');
      if (!DEFAULT_PASSWORD) {
        console.warn(`[SEGURIDAD] Usuario inicial '${DEFAULT_USERNAME}' creado con contraseña temporal generada: ${initPass}`);
      }
      const def = hashPassword(initPass);
      db.prepare("INSERT OR IGNORE INTO users (username, password_hash, password_salt, is_default, token_version) VALUES (?, ?, ?, 1, 1)").run(
        DEFAULT_USERNAME, def.hash, def.salt
      );
    }
  }

  // 3. Provision secondary user only if GEMMA_INITIAL_PASSWORD env var is explicitly set
  const gemmaEnvPass = process.env.GEMMA_INITIAL_PASSWORD;
  if (gemmaEnvPass) {
    const gemmaExists = db.prepare("SELECT id FROM users WHERE username = 'Gemma' COLLATE NOCASE").get();
    if (!gemmaExists) {
      const gemmaPass = hashPassword(gemmaEnvPass);
      db.prepare("INSERT INTO users (username, password_hash, password_salt, is_default, token_version) VALUES ('Gemma', ?, ?, 0, 1)").run(
        gemmaPass.hash, gemmaPass.salt
      );
    }
  }
}

export function getAllUsers(): AppUser[] {
  initAuthInDb();
  const db = getDb();
  const rows = db.prepare("SELECT id, username, is_default, token_version, creado_en FROM users ORDER BY id ASC").all() as any[];
  return rows.map(r => ({
    id: r.id,
    username: r.username,
    is_default: r.is_default === 1,
    token_version: r.token_version,
    creado_en: r.creado_en
  }));
}

export function getUserByUsername(username: string): (AppUser & { password_hash: string; password_salt: string }) | null {
  initAuthInDb();
  const db = getDb();
  const row = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username.trim()) as any;
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    is_default: row.is_default === 1,
    token_version: row.token_version,
    creado_en: row.creado_en,
    password_hash: row.password_hash,
    password_salt: row.password_salt
  };
}

export function getStoredAuthTokenVersion(username?: string): number {
  initAuthInDb();
  const db = getDb();
  if (username) {
    const row = db.prepare("SELECT token_version FROM users WHERE username = ? COLLATE NOCASE").get(username.trim()) as { token_version: number } | undefined;
    if (row && Number.isFinite(row.token_version)) {
      return row.token_version;
    }
  }
  const maxRow = db.prepare("SELECT MAX(token_version) as max_v FROM users").get() as { max_v: number } | undefined;
  return maxRow && Number.isFinite(maxRow.max_v) ? maxRow.max_v : 1;
}

export function getStoredAuth(username?: string): { username: string; hash: string; salt: string; isDefault: boolean } {
  initAuthInDb();
  const db = getDb();
  let row: any = null;
  if (username) {
    row = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username.trim());
  }
  if (!row) {
    row = db.prepare("SELECT * FROM users ORDER BY id ASC LIMIT 1").get();
  }
  if (!row) {
    return {
      username: DEFAULT_USERNAME,
      hash: '',
      salt: '',
      isDefault: true
    };
  }
  return {
    username: row.username,
    hash: row.password_hash,
    salt: row.password_salt,
    isDefault: row.is_default === 1
  };
}

export function verifyCredentials(usernameAttempt: string, passwordAttempt: string): { success: boolean; username?: string; tokenVersion?: number; error?: string } {
  initAuthInDb();
  const db = getDb();
  const cleanAttempt = (usernameAttempt || '').trim();
  if (!cleanAttempt || !passwordAttempt) {
    return { success: false, error: 'Usuario o contraseña incorrectos.' };
  }

  const user = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(cleanAttempt) as any;
  if (!user) {
    return { success: false, error: 'Usuario o contraseña incorrectos.' };
  }

  const isValid = verifyPassword(passwordAttempt, user.password_hash, user.password_salt);
  if (!isValid) {
    return { success: false, error: 'Usuario o contraseña incorrectos.' };
  }

  // Transparently upgrade legacy 10k-iteration hashes to 210k iterations on login
  if (!String(user.password_hash).startsWith(PBKDF2_PREFIX)) {
    const upgraded = hashPassword(passwordAttempt);
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(
      upgraded.hash,
      upgraded.salt,
      user.id
    );
  }

  return { success: true, username: user.username, tokenVersion: user.token_version };
}

export function createUser(username: string, password: string): { success: boolean; user?: AppUser; error?: string } {
  initAuthInDb();
  const db = getDb();
  const cleanUser = (username || '').trim();
  if (!cleanUser || cleanUser.length < 2) {
    return { success: false, error: 'El nombre de usuario debe tener al menos 2 caracteres.' };
  }
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return { success: false, error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.` };
  }

  const existing = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(cleanUser);
  if (existing) {
    return { success: false, error: `El usuario '${cleanUser}' ya existe.` };
  }

  const { hash, salt } = hashPassword(password);
  const info = db.prepare("INSERT INTO users (username, password_hash, password_salt, is_default, token_version) VALUES (?, ?, ?, 0, 1)").run(
    cleanUser, hash, salt
  );

  return {
    success: true,
    user: {
      id: Number(info.lastInsertRowid),
      username: cleanUser,
      is_default: false,
      token_version: 1,
      creado_en: new Date().toISOString()
    }
  };
}

export function deleteUser(usernameToDelete: string, currentLoggedUsername?: string): { success: boolean; error?: string } {
  initAuthInDb();
  const db = getDb();
  const cleanUser = (usernameToDelete || '').trim();

  if (cleanUser.toLowerCase() === 'admin') {
    return { success: false, error: 'No se puede eliminar el usuario administrador principal del sistema.' };
  }

  const userToDelete = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(cleanUser) as any;
  if (!userToDelete) {
    return { success: false, error: 'El usuario especificado no existe.' };
  }
  if (userToDelete.is_default === 1) {
    return { success: false, error: 'No se puede eliminar el usuario predeterminado del sistema.' };
  }

  const countRow = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
  if (countRow.c <= 1) {
    return { success: false, error: 'No se puede eliminar el único usuario del sistema.' };
  }

  if (currentLoggedUsername && cleanUser.toLowerCase() === currentLoggedUsername.trim().toLowerCase()) {
    return { success: false, error: 'No puedes eliminar tu propio usuario mientras tienes la sesión activa.' };
  }

  const res = db.prepare("DELETE FROM users WHERE username = ? COLLATE NOCASE").run(cleanUser);
  if (res.changes === 0) {
    return { success: false, error: 'El usuario especificado no existe.' };
  }

  return { success: true };
}

export function updateStoredCredentials(currentUsername: string, newUsername?: string, newPassword?: string): { updatedUsername: string; tokenVersion: number } {
  initAuthInDb();
  const db = getDb();
  const user = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(currentUsername.trim()) as any;
  if (!user) {
    throw new Error('Usuario no encontrado.');
  }

  let finalUsername = user.username;
  if (newUsername && newUsername.trim().length > 0) {
    const cleanNew = newUsername.trim();
    if (cleanNew.toLowerCase() !== user.username.toLowerCase()) {
      const existing = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(cleanNew);
      if (existing) {
        throw new Error(`El nombre de usuario '${cleanNew}' ya está en uso.`);
      }
      db.prepare("UPDATE users SET username = ? WHERE id = ?").run(cleanNew, user.id);
      finalUsername = cleanNew;
    }
  }

  let finalVersion = user.token_version;
  if (newPassword && newPassword.trim().length > 0) {
    const { hash, salt } = hashPassword(newPassword.trim());
    finalVersion = (user.token_version || 1) + 1;
    db.prepare("UPDATE users SET password_hash = ?, password_salt = ?, is_default = 0, token_version = ? WHERE id = ?").run(
      hash, salt, finalVersion, user.id
    );
  }

  return { updatedUsername: finalUsername, tokenVersion: finalVersion };
}

/**
 * Validates request authentication against both cryptographic HMAC signature and
 * stateful SQLite user record (checking user existence and token_version for immediate revocation).
 */
export async function verifyApiAuth(req: NextRequest): Promise<{ valid: boolean; user?: AppUser; error?: string }> {
  initAuthInDb();
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return { valid: false, error: 'No autorizado: falta cookie de sesión' };
  }

  const check = await verifySessionToken(token);
  if (!check.valid || !check.username) {
    return { valid: false, error: 'Sesión inválida o expirada' };
  }

  const user = getUserByUsername(check.username);
  if (!user) {
    return { valid: false, error: 'Usuario inexistente o dado de baja' };
  }

  if (check.version !== undefined && check.version < user.token_version) {
    return { valid: false, error: 'Sesión revocada por cambio de credenciales' };
  }

  return {
    valid: true,
    user: {
      id: user.id,
      username: user.username,
      is_default: user.is_default,
      token_version: user.token_version,
      creado_en: user.creado_en
    }
  };
}

/**
 * Enforces that the request comes from an authenticated primary administrator.
 */
export async function requireAdminAuth(req: NextRequest): Promise<{ ok: boolean; status: number; error?: string }> {
  const auth = await verifyApiAuth(req);
  if (!auth.valid || !auth.user) {
    return { ok: false, status: 401, error: auth.error || 'No autorizado' };
  }
  if (!auth.user.is_default && auth.user.username.toLowerCase() !== 'admin') {
    return { ok: false, status: 403, error: 'Solo el administrador principal puede realizar esta acción.' };
  }
  return { ok: true, status: 200 };
}

/**
 * Convenience guard for API Route Handlers: enforces stateful session verification
 * (HMAC + SQLite user existence + token_version) and returns a 401 NextResponse on failure.
 */
export async function requireApiAuth(
  req: NextRequest
): Promise<{ user: AppUser } | { response: NextResponse }> {
  const auth = await verifyApiAuth(req);
  if (!auth.valid || !auth.user) {
    logSecurityEvent('api_auth_denied', { path: req.nextUrl.pathname, method: req.method });
    return {
      response: NextResponse.json(
        { success: false, error: auth.error || 'No autorizado' },
        { status: 401 }
      ),
    };
  }
  return { user: auth.user };
}

export type PortalAccessResult =
  | { ok: true; portalToken: any }
  | {
      ok: false;
      status: 403 | 404 | 410 | 429;
      error: string;
      requiresPin?: boolean;
      pinProvided?: boolean;
      remainingAttempts?: number;
      isBlocked?: boolean;
      retryAfterSeconds?: number;
      portalToken?: any;
    };

const PORTAL_PIN_WINDOW_MS = 15 * 60 * 1000;
const PORTAL_PIN_IP_MAX_ATTEMPTS = 5;
const PORTAL_PIN_TOKEN_MAX_ATTEMPTS = 10;

function constantTimeStringEqual(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Single authority for portal token + optional PIN verification.
 * Enforces both per-IP and per-token brute-force rate limits (mitigating X-Forwarded-For spoofing).
 */
export function verifyPortalAccess(params: {
  token: string;
  providedPin?: string | null;
  clientIp?: string | null;
  now?: number;
}): PortalAccessResult {
  const { token } = params;
  const now = params.now ?? Date.now();

  const portalToken = getPortalToken(token);
  if (!portalToken) {
    return { ok: false, status: 404, error: 'Enlace de acceso no válido o inexistente' };
  }

  if (!portalToken.activo) {
    return { ok: false, status: 403, error: 'Este enlace de acceso ha sido revocado por el titular' };
  }

  if (portalToken.fecha_expiracion) {
    const expDate = new Date(portalToken.fecha_expiracion);
    if (now > expDate.getTime()) {
      return { ok: false, status: 410, error: 'Este enlace de acceso ha caducado' };
    }
  }

  const expectedPin = portalToken.pin_code?.trim() || '';
  if (expectedPin.length > 0) {
    const clientIp = (params.clientIp || '').trim() || 'unknown-portal-client';
    const ipRateLimitKey = `portal_pin_${token}_${clientIp}`;
    const tokenRateLimitKey = `portal_pin_token_${token}`;

    const ipLimit = checkRateLimit(ipRateLimitKey, PORTAL_PIN_IP_MAX_ATTEMPTS, PORTAL_PIN_WINDOW_MS, now);
    const tokenLimit = checkRateLimit(tokenRateLimitKey, PORTAL_PIN_TOKEN_MAX_ATTEMPTS, PORTAL_PIN_WINDOW_MS, now);
    if (!ipLimit.allowed || !tokenLimit.allowed) {
      const retryAfterSeconds = Math.max(ipLimit.retryAfterSeconds || 0, tokenLimit.retryAfterSeconds || 0);
      logSecurityEvent('portal_pin_rate_limited', { ip: clientIp, tokenPrefix: token.slice(0, 6) });
      return {
        ok: false,
        status: 429,
        requiresPin: true,
        retryAfterSeconds,
        portalToken,
        error: `Demasiados intentos incorrectos de PIN. Por favor, espera ${retryAfterSeconds} segundos antes de volver a intentarlo.`,
      };
    }

    const actualPin = (params.providedPin || '').trim();
    if (!constantTimeStringEqual(expectedPin, actualPin)) {
      if (params.providedPin) {
        const failStatus = consumeRateLimit(ipRateLimitKey, PORTAL_PIN_IP_MAX_ATTEMPTS, PORTAL_PIN_WINDOW_MS, PORTAL_PIN_WINDOW_MS, now);
        consumeRateLimit(tokenRateLimitKey, PORTAL_PIN_TOKEN_MAX_ATTEMPTS, PORTAL_PIN_WINDOW_MS, PORTAL_PIN_WINDOW_MS, now);
        logSecurityEvent('portal_pin_failed', { ip: clientIp, tokenPrefix: token.slice(0, 6), blocked: failStatus.isBlocked });
        return {
          ok: false,
          status: 403,
          requiresPin: true,
          pinProvided: true,
          remainingAttempts: failStatus.remainingAttempts,
          isBlocked: failStatus.isBlocked,
          portalToken,
          error: failStatus.isBlocked
            ? 'Demasiados intentos fallidos. Bloqueado temporalmente durante 15 minutos.'
            : `Código PIN incorrecto. Intentos restantes: ${failStatus.remainingAttempts}`,
        };
      }

      return {
        ok: false,
        status: 403,
        requiresPin: true,
        pinProvided: false,
        portalToken,
        error: 'Se requiere código PIN para acceder',
      };
    }

    resetRateLimit(ipRateLimitKey);
    resetRateLimit(tokenRateLimitKey);
  }

  return { ok: true, portalToken };
}
