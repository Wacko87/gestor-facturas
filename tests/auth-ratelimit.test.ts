import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context);
    }
    const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
    const hasExtension = /\.[mc]?[jt]sx?$/.test(specifier);
    if (isRelative && !hasExtension && context.parentURL) {
      const base = new URL(specifier, context.parentURL);
      for (const suffix of ['.ts', '.tsx', '/index.ts']) {
        const candidate = new URL(base.href + suffix);
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { checkRateLimit, consumeRateLimit, resetRateLimit } = await import('../src/lib/rate-limit');
const { setDbForTesting } = await import('../src/lib/db/connection');
const { initSchema } = await import('../src/lib/db/schema');
const { createPortalToken, revokePortalToken } = await import('../src/lib/db/config');
const { verifyPortalAccess } = await import('../src/lib/auth');

let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  initSchema(db);
  setDbForTesting(db);
});

afterEach(() => {
  setDbForTesting(null);
  db.close();
});

test('checkRateLimit / consumeRateLimit / resetRateLimit obey an injectable clock', () => {
  const key = 'test_bucket_clock';
  resetRateLimit(key);
  const t0 = 1_000_000;
  const windowMs = 60_000;

  assert.equal(checkRateLimit(key, 2, windowMs, t0).allowed, true);
  assert.equal(checkRateLimit(key, 2, windowMs, t0).remaining, 2);

  const first = consumeRateLimit(key, 2, windowMs, windowMs, t0);
  assert.equal(first.isBlocked, false);
  assert.equal(first.remaining, 1);

  const second = consumeRateLimit(key, 2, windowMs, windowMs, t0 + 1_000);
  assert.equal(second.isBlocked, true);
  assert.equal(second.retryAfterSeconds, 60);

  const blocked = checkRateLimit(key, 2, windowMs, t0 + 10_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok((blocked.retryAfterSeconds ?? 0) > 0);

  // After window/block expires, limiter opens again
  const afterWindow = checkRateLimit(key, 2, windowMs, t0 + 120_000);
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 2);

  resetRateLimit(key);
});

test('verifyPortalAccess rejects missing, revoked, and expired tokens', () => {
  assert.equal(verifyPortalAccess({ token: 'does-not-exist' }).ok, false);
  const missing = verifyPortalAccess({ token: 'does-not-exist' });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 404);

  const revoked = createPortalToken({ nombre_gestor: 'Gestoria Revocada', ano: 2026, trimestre: 4 });
  revokePortalToken(revoked.token);
  const revokedRes = verifyPortalAccess({ token: revoked.token });
  assert.equal(revokedRes.ok, false);
  if (!revokedRes.ok) assert.equal(revokedRes.status, 403);

  const expired = createPortalToken({
    nombre_gestor: 'Gestoria Caducada',
    ano: 2026,
    trimestre: 4,
    dias_validez: 1,
  });
  const expiredRes = verifyPortalAccess({ token: expired.token, now: Date.now() + 2 * 24 * 60 * 60 * 1000 });
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) assert.equal(expiredRes.status, 410);
});

test('verifyPortalAccess enforces PIN check and dual IP + token rate limits', () => {
  const tokenObj = createPortalToken({
    nombre_gestor: 'Gestoria PIN',
    ano: 2026,
    trimestre: 4,
    pin_code: '4829',
  });
  const now = 5_000_000;

  // Missing PIN -> 403 requiring PIN
  const noPin = verifyPortalAccess({ token: tokenObj.token, clientIp: '198.51.100.1', now });
  assert.equal(noPin.ok, false);
  if (!noPin.ok) {
    assert.equal(noPin.status, 403);
    assert.equal(noPin.requiresPin, true);
    assert.equal(noPin.pinProvided, false);
  }

  // 5 wrong attempts from same IP -> blocks IP
  for (let i = 0; i < 5; i++) {
    verifyPortalAccess({ token: tokenObj.token, providedPin: '0000', clientIp: '198.51.100.1', now: now + i });
  }
  const ipBlocked = verifyPortalAccess({ token: tokenObj.token, providedPin: '4829', clientIp: '198.51.100.1', now: now + 10 });
  assert.equal(ipBlocked.ok, false);
  if (!ipBlocked.ok) assert.equal(ipBlocked.status, 429);

  // 5 more wrong attempts from another IP -> exhausts token-level cap (10 total)
  for (let i = 0; i < 5; i++) {
    verifyPortalAccess({ token: tokenObj.token, providedPin: '1111', clientIp: '198.51.100.2', now: now + 20 + i });
  }
  const tokenBlocked = verifyPortalAccess({ token: tokenObj.token, providedPin: '4829', clientIp: '198.51.100.3', now: now + 40 });
  assert.equal(tokenBlocked.ok, false);
  if (!tokenBlocked.ok) assert.equal(tokenBlocked.status, 429);

  // After window expires, valid PIN succeeds and resets limits
  const ok = verifyPortalAccess({ token: tokenObj.token, providedPin: '4829', clientIp: '198.51.100.3', now: now + 20 * 60 * 1000 });
  assert.equal(ok.ok, true);
});
