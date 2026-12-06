// Pure Web Crypto API session token generator and verifier
// 100% compatible with Next.js Edge Runtime, Middleware, Node.js and Browser

export const AUTH_COOKIE_NAME = 'gestor_session';

// Dynamic fallback secret generated at runtime if AUTH_SECRET env var is omitted
// Prevents pre-computed HMAC signatures using repository default strings
let dynamicFallbackSecret: string | null = null;

function getSecret(): string {
  const secret = typeof process !== 'undefined' && process.env ? process.env.AUTH_SECRET : undefined;
  if (secret && !secret.includes('local_dev_secret') && secret.trim().length >= 32) {
    return secret.trim();
  }
  if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'production') {
    if (secret && secret.includes('local_dev_secret')) {
      console.warn('[SEGURIDAD] Advertencia: AUTH_SECRET utiliza el valor por defecto de desarrollo. Configura una clave aleatoria de 32 bytes.');
    }
  }
  if (!dynamicFallbackSecret) {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint8Array(32);
      crypto.getRandomValues(arr);
      dynamicFallbackSecret = Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    } else {
      dynamicFallbackSecret = 'gestor_fallback_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
    }
  }
  return secret || dynamicFallbackSecret;
}

function base64UrlEncode(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(b64: string): string {
  let base64 = b64.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(b64: string): Uint8Array {
  let base64 = b64.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function createSessionToken(
  username: string, 
  durationSeconds: number = 7 * 24 * 60 * 60,
  version: number = 1
): Promise<string> {
  const secret = getSecret();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const payload = JSON.stringify({
    u: username,
    v: version,
    exp: Date.now() + durationSeconds * 1000,
    iat: Date.now(),
  });

  const payloadB64 = base64UrlEncode(payload);
  const signatureBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  const signatureB64 = bufferToBase64Url(signatureBuf);

  return `${payloadB64}.${signatureB64}`;
}

export async function verifySessionToken(token: string): Promise<{ valid: boolean; username?: string; version?: number }> {
  try {
    if (!token || typeof token !== 'string') return { valid: false };
    const parts = token.split('.');
    if (parts.length !== 2) return { valid: false };

    const [payloadB64, signatureB64] = parts;
    const secret = getSecret();
    const encoder = new TextEncoder();

    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const sigBytes = base64UrlToUint8Array(signatureB64);
    const isValidSig = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as unknown as BufferSource,
      encoder.encode(payloadB64)
    );

    if (!isValidSig) return { valid: false };

    const payloadJson = base64UrlDecode(payloadB64);
    const payload = JSON.parse(payloadJson);

    if (!payload.u || !payload.exp || typeof payload.exp !== 'number') {
      return { valid: false };
    }

    if (Date.now() > payload.exp) {
      return { valid: false };
    }

    return { valid: true, username: payload.u, version: typeof payload.v === 'number' ? payload.v : 1 };
  } catch {
    return { valid: false };
  }
}
