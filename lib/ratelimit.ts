/**
 * Sliding-window rate limiter, kept in memory.
 *
 * Applied only to requests that spend the server's own API key. On serverless
 * hosts each warm instance keeps its own window, so the effective limit is
 * "per IP, per instance": good enough to stop casual abuse of a demo, not a
 * billing guarantee.
 */

export type RateResult = { ok: boolean; limit: number; remaining: number; resetMs: number };

export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    public readonly limit: number,
    public readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  check(key: string, now = Date.now()): RateResult {
    const from = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > from);

    if (list.length >= this.limit) {
      this.hits.set(key, list);
      return { ok: false, limit: this.limit, remaining: 0, resetMs: list[0] + this.windowMs - now };
    }

    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) this.prune(now);
    return {
      ok: true,
      limit: this.limit,
      remaining: this.limit - list.length,
      resetMs: list[0] + this.windowMs - now,
    };
  }

  private prune(now: number) {
    const from = now - this.windowMs;
    for (const [k, v] of this.hits) {
      if (!v.some((t) => t > from)) this.hits.delete(k);
    }
  }
}

function intEnv(name: string, fallback: number) {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

let shared: RateLimiter | null = null;

export function serverKeyLimiter(): RateLimiter {
  if (!shared) {
    shared = new RateLimiter(
      intEnv("KORE_RATE_LIMIT", 20),
      intEnv("KORE_RATE_WINDOW_SECONDS", 600) * 1000,
    );
  }
  return shared;
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-nf-client-connection-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}
