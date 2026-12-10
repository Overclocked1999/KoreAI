/**
 * Model health, kept in memory on the server.
 *
 * Two sources feed it: real chat requests (passive) and a light probe of the
 * NVIDIA catalog that /api/models runs at most every PROBE_TTL (active).
 * A model that fails twice in a row, or that NVIDIA says no longer exists,
 * is marked down and hidden from Auto and the picker for a while.
 */

import type { Health } from "./catalog";

type Entry = { fails: number; gone: boolean; lastMs?: number; tps?: number; at: number };

export type Speed = { ttftMs?: number; tps?: number };

export const DOWN_FOR_MS = 15 * 60 * 1000;
export const GONE_FOR_MS = 60 * 60 * 1000;
export const SLOW_MS = 8_000;
/** Below this many tokens per second a model counts as slow. */
export const SLOW_TPS = 15;

export class HealthStore {
  private map = new Map<string, Entry>();

  success(model: string, latencyMs?: number, now = Date.now(), tps?: number) {
    const prev = this.map.get(model);
    this.map.set(model, { fails: 0, gone: false, lastMs: latencyMs ?? prev?.lastMs, tps: tps ?? prev?.tps, at: now });
  }

  /** Record measured output speed (tokens per second) after a reply finishes. */
  speed(model: string, tps: number, now = Date.now()) {
    const prev = this.map.get(model);
    // Smooth a little so one odd reply doesn't flip the verdict.
    const smoothed = prev?.tps !== undefined ? prev.tps * 0.4 + tps * 0.6 : tps;
    this.map.set(model, { fails: 0, gone: false, lastMs: prev?.lastMs, tps: smoothed, at: now });
  }

  measured(model: string): Speed {
    const e = this.map.get(model);
    return e ? { ttftMs: e.lastMs, tps: e.tps } : {};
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
    // One recent failure or timeout: still offered, but treated as slow.
    if (e.fails === 1 && age < DOWN_FOR_MS) return "slow";
    if (e.fails === 0 && ((e.lastMs !== undefined && e.lastMs > SLOW_MS) || (e.tps !== undefined && e.tps < SLOW_TPS))) return "slow";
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
