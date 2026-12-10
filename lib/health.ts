/**
 * Model health, kept in memory on the server.
 *
 * Two sources feed it: real chat requests (passive) and a light probe of the
 * NVIDIA catalog that /api/models runs at most every PROBE_TTL (active).
 * A model that fails twice in a row, or that NVIDIA says no longer exists,
 * is marked down and hidden from Auto and the picker for a while.
 */

import type { Health } from "./catalog";

type Entry = { fails: number; gone: boolean; lastMs?: number; at: number };

export const DOWN_FOR_MS = 15 * 60 * 1000;
export const GONE_FOR_MS = 60 * 60 * 1000;
export const SLOW_MS = 8_000;

export class HealthStore {
  private map = new Map<string, Entry>();

  success(model: string, latencyMs?: number, now = Date.now()) {
    this.map.set(model, { fails: 0, gone: false, lastMs: latencyMs, at: now });
  }

  failure(model: string, opts: { gone?: boolean; hard?: boolean } = {}, now = Date.now()) {
    const prev = this.map.get(model);
    this.map.set(model, { fails: Math.max((prev?.fails ?? 0) + 1, opts.hard ? 2 : 0), gone: !!opts.gone || !!prev?.gone, lastMs: prev?.lastMs, at: now });
  }

  status(model: string, now = Date.now()): Health {
    const e = this.map.get(model);
    if (!e) return "unknown";
    const age = now - e.at;
    if (e.gone && age < GONE_FOR_MS) return "down";
    if (e.fails >= 2 && age < DOWN_FOR_MS) return "down";
    if (e.fails === 0 && e.lastMs !== undefined && e.lastMs > SLOW_MS) return "slow";
    return e.fails === 0 ? "ok" : "unknown";
  }

  clear() {
    this.map.clear();
  }
}

let shared: HealthStore | null = null;
export function healthStore(): HealthStore {
  shared ??= new HealthStore();
  return shared;
}

export function isModelGone(status: number, message: string): boolean {
  if (status === 404 || status === 410) return true;
  return /end of life|no longer available|not found|does not exist|unknown model|model.*unavailable|deprecated/i.test(message);
}
