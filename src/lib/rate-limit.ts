// Generic in-memory sliding window rate limiter (with optional injectable clock for tests)

interface RateLimitEntry {
  attempts: number;
  firstAttempt: number;
  blockedUntil: number;
}

const memoryStore = new Map<string, RateLimitEntry>();

// Clean up expired entries every 10 minutes
if (typeof setInterval !== 'undefined') {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore.entries()) {
      if (now > entry.blockedUntil && now - entry.firstAttempt > 15 * 60 * 1000) {
        memoryStore.delete(key);
      }
    }
  }, 10 * 60 * 1000);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

export function checkRateLimit(
  key: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000,
  now: number = Date.now()
): { allowed: boolean; remainingAttempts: number; remaining: number; retryAfterSeconds?: number } {
  const entry = memoryStore.get(key);

  if (!entry) {
    return { allowed: true, remainingAttempts: maxAttempts, remaining: maxAttempts };
  }

  // If currently blocked
  if (entry.blockedUntil > now) {
    const retryAfterSeconds = Math.ceil((entry.blockedUntil - now) / 1000);
    return { allowed: false, remainingAttempts: 0, remaining: 0, retryAfterSeconds };
  }

  // If window expired, reset
  if (now - entry.firstAttempt > windowMs) {
    memoryStore.delete(key);
    return { allowed: true, remainingAttempts: maxAttempts, remaining: maxAttempts };
  }

  const remaining = Math.max(0, maxAttempts - entry.attempts);
  return { allowed: remaining > 0, remainingAttempts: remaining, remaining };
}

export function consumeRateLimit(
  key: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000,
  blockDurationMs: number = windowMs,
  now: number = Date.now()
): { remainingAttempts: number; remaining: number; isBlocked: boolean; retryAfterSeconds?: number } {
  let entry = memoryStore.get(key);

  if (!entry || (now - entry.firstAttempt > windowMs && entry.blockedUntil <= now)) {
    entry = { attempts: 1, firstAttempt: now, blockedUntil: 0 };
  } else {
    entry.attempts += 1;
  }

  if (entry.attempts >= maxAttempts) {
    entry.blockedUntil = now + blockDurationMs;
    memoryStore.set(key, entry);
    const retryAfterSeconds = Math.ceil(blockDurationMs / 1000);
    return { remainingAttempts: 0, remaining: 0, isBlocked: true, retryAfterSeconds };
  }

  memoryStore.set(key, entry);
  const remaining = maxAttempts - entry.attempts;
  return { remainingAttempts: remaining, remaining, isBlocked: false };
}

export function resetRateLimit(key: string): void {
  memoryStore.delete(key);
}

// Backward-compatible login aliases
export function checkLoginRateLimit(
  ipOrKey: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000
): { allowed: boolean; remainingAttempts: number; retryAfterSeconds?: number } {
  const res = checkRateLimit(ipOrKey, maxAttempts, windowMs);
  return {
    allowed: res.allowed,
    remainingAttempts: res.remainingAttempts,
    retryAfterSeconds: res.retryAfterSeconds,
  };
}

export function recordFailedLogin(
  ipOrKey: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000,
  blockDurationMs: number = 15 * 60 * 1000
): { remainingAttempts: number; isBlocked: boolean; retryAfterSeconds?: number } {
  const res = consumeRateLimit(ipOrKey, maxAttempts, windowMs, blockDurationMs);
  return {
    remainingAttempts: res.remainingAttempts,
    isBlocked: res.isBlocked,
    retryAfterSeconds: res.retryAfterSeconds,
  };
}

export function resetLoginRateLimit(ipOrKey: string): void {
  resetRateLimit(ipOrKey);
}
