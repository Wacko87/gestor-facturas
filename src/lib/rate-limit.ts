// In-memory sliding window rate limiter for login brute-force mitigation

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

export function checkLoginRateLimit(
  ipOrKey: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000
): { allowed: boolean; remainingAttempts: number; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = memoryStore.get(ipOrKey);

  if (!entry) {
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  // If currently blocked
  if (entry.blockedUntil > now) {
    const retryAfterSeconds = Math.ceil((entry.blockedUntil - now) / 1000);
    return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
  }

  // If window expired, reset
  if (now - entry.firstAttempt > windowMs) {
    memoryStore.delete(ipOrKey);
    return { allowed: true, remainingAttempts: maxAttempts };
  }

  const remaining = Math.max(0, maxAttempts - entry.attempts);
  return { allowed: remaining > 0, remainingAttempts: remaining };
}

export function recordFailedLogin(
  ipOrKey: string,
  maxAttempts: number = 5,
  windowMs: number = 15 * 60 * 1000,
  blockDurationMs: number = 15 * 60 * 1000
): { remainingAttempts: number; isBlocked: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  let entry = memoryStore.get(ipOrKey);

  if (!entry || (now - entry.firstAttempt > windowMs && entry.blockedUntil <= now)) {
    entry = { attempts: 1, firstAttempt: now, blockedUntil: 0 };
  } else {
    entry.attempts += 1;
  }

  if (entry.attempts >= maxAttempts) {
    entry.blockedUntil = now + blockDurationMs;
    memoryStore.set(ipOrKey, entry);
    const retryAfterSeconds = Math.ceil(blockDurationMs / 1000);
    return { remainingAttempts: 0, isBlocked: true, retryAfterSeconds };
  }

  memoryStore.set(ipOrKey, entry);
  return { remainingAttempts: maxAttempts - entry.attempts, isBlocked: false };
}

export function resetLoginRateLimit(ipOrKey: string): void {
  memoryStore.delete(ipOrKey);
}
