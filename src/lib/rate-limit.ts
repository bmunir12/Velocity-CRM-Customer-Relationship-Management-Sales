import 'server-only';

interface Bucket {
  count: number;
  resetAt: number;
}

const globalStore = globalThis as unknown as { __vcRateLimit?: Map<string, Bucket>; __vcRateLimitTimer?: ReturnType<typeof setInterval> };
const store: Map<string, Bucket> = globalStore.__vcRateLimit ?? new Map();
globalStore.__vcRateLimit = store;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory fixed-window rate limiter (per server instance). Used for login
 * throttling and other sensitive endpoints in addition to database-backed
 * account lockout.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const bucket = store.get(key);
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}

// Periodically evict expired buckets so the map cannot grow without bound.
if (!globalStore.__vcRateLimitTimer) {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of store) {
      if (bucket.resetAt <= now) store.delete(key);
    }
  }, 5 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  globalStore.__vcRateLimitTimer = timer;
}
