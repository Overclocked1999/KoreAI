/**
 * KoreAI model router for the NVIDIA Inference API (OpenAI-compatible).
 *
 *  - Light / Medium / Heavy candidate lists, overridable through env
 *  - Configured models are tried first; /v1/models discovery is only a fallback
 *  - The last working model is cached per tier *and per API key*
 *  - Retired models and rate-limited models fall through to the next candidate
 *  - A first-byte timeout per tier; the stream itself is not cut off
 */

import { createHash } from "node:crypto";
import type { Tier } from "./classify";
import type { ChatMessage } from "./validate";

export const DEFAULT_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";

export const DEFAULT_TIERS: Record<Tier, string[]> = {
  light: ["poolside/laguna-xs-2.1", "nvidia/nemotron-3.5-lightning-30b-a3b", "openai/gpt-oss-20b"],
  medium: ["nvidia/nemotron-3.5-lightning-30b-a3b", "poolside/laguna-xs-2.1", "openai/gpt-oss-20b"],
  heavy: ["nvidia/nemotron-3.5-lightning-30b-a3b", "openai/gpt-oss-20b", "z-ai/glm-5.3"],
};

const TIER_SETTINGS: Record<Tier, { maxTokens: number; temperature: number; timeoutMs: number }> = {
  light: { maxTokens: 1024, temperature: 0.3, timeoutMs: 10_000 },
  medium: { maxTokens: 4096, temperature: 0.6, timeoutMs: 20_000 },
  heavy: { maxTokens: 16_384, temperature: 0.55, timeoutMs: 35_000 },
};

const NOT_CHAT = /embed|rerank|guard|safety|reward|retriev|parse|ocr|tts|whisper|flux|stable-diffusion|clip|riva|parakeet|canary/i;
const DISCOVERY_TTL = 5 * 60 * 1000;

export class ApiError extends Error {
  constructor(message: string, public status = 500, public code = "upstream_error") {
    super(message);
    this.name = "ApiError";
  }
}

export type RouteResult = { response: Response; model: string; tier: Tier; attempts: string[] };

export type RouteOptions = {
  tier: Tier;
  apiKey: string;
  thinking?: boolean;
  temperature?: number;
  signal?: AbortSignal;
};

function envList(name: string, fallback: string[]) {
  const list = (process.env[name] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : fallback;
}

export function apiUrl(): string {
  return process.env.NVIDIA_API_URL || process.env.QWEN_API_URL || DEFAULT_API_URL;
}

export function serverApiKey(): string | undefined {
  return process.env.NVIDIA_API_KEY || process.env.QWEN_API_KEY || undefined;
}

export function getModelTiers(): Record<Tier, string[]> {
  return {
    light: envList("KORE_LIGHT_MODELS", DEFAULT_TIERS.light),
    medium: envList("KORE_MEDIUM_MODELS", DEFAULT_TIERS.medium),
    heavy: envList("KORE_HEAVY_MODELS", DEFAULT_TIERS.heavy),
  };
}

const fingerprint = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 12);

const workingModels = new Map<string, string>();
const discovered = new Map<string, { at: number; models: string[] }>();

export function orderCandidates(configured: string[], working?: string): string[] {
  return working && configured.includes(working)
    ? [working, ...configured.filter((m) => m !== working)]
    : working
      ? [working, ...configured]
      : [...configured];
}

export function tierScore(model: string, tier: Tier): number {
  const id = model.toLowerCase();
  const heavy = /ultra|340b|253b|235b|120b|405b|glm-5(?!.*flash)|deepseek-v\d(?!.*flash)|kimi-k3/;
  const medium = /70b|72b|49b|lightning|nemotron|flash|kimi-k2|qwen3/;
  const light = /nano|mini|small|xs|8b|9b|12b|14b|20b|32b|laguna|gpt-oss/;
  const h = heavy.test(id), m = medium.test(id), l = light.test(id);
  if (tier === "heavy") return h ? 100 : m ? 60 : l ? 20 : 40;
  if (tier === "medium") return m ? 100 : h ? 70 : l ? 45 : 55;
  return l ? 100 : m ? 70 : h ? 30 : 50;
}

async function discoverModels(url: string, key: string, signal?: AbortSignal): Promise<string[]> {
  const fp = fingerprint(key);
  const hit = discovered.get(fp);
  if (hit && Date.now() - hit.at < DISCOVERY_TTL) return hit.models;

  try {
    const res = await fetch(url.replace(/\/chat\/completions\/?$/, "/models"), {
      headers: { Authorization: `Bearer ${key}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { id?: string }[] };
    const models = (json.data ?? []).map((m) => m.id).filter((id): id is string => !!id && !NOT_CHAT.test(id));
    discovered.set(fp, { at: Date.now(), models });
    return models;
  } catch {
    return [];
  }
}

export function extractErrorMessage(body: string, status: number): string {
  try {
    const json = JSON.parse(body);
    const msg = json?.error?.message ?? (typeof json?.error === "string" ? json.error : null) ?? json?.detail ?? json?.message;
    if (msg) return typeof msg === "string" ? msg : JSON.stringify(msg);
  } catch {
    /* not JSON */
  }
  return body.trim().slice(0, 500) || `Upstream API returned HTTP ${status}`;
}

export function isModelGone(status: number, message: string): boolean {
  if (status === 404 || status === 410) return true;
  return /end of life|no longer available|not found|does not exist|unknown model|model.*unavailable/i.test(message);
}

export async function routeChat(messages: ChatMessage[], opts: RouteOptions): Promise<RouteResult> {
  const url = apiUrl();
  const { tier, apiKey } = opts;
  const settings = TIER_SETTINGS[tier];
  const cacheKey = `${fingerprint(apiKey)}:${tier}`;
  const attempts: string[] = [];
  const thinking = tier !== "light" && !!opts.thinking;

  async function attempt(models: string[]): Promise<RouteResult | null> {
    for (const model of models) {
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), settings.timeoutMs);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout.signal]) : timeout.signal;

      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            model,
            messages,
            stream: true,
            max_tokens: settings.maxTokens,
            temperature: opts.temperature ?? settings.temperature,
            top_p: 0.9,
            chat_template_kwargs: { enable_thinking: thinking },
          }),
          signal,
        });
      } catch (err) {
        clearTimeout(timer);
        if (opts.signal?.aborted) throw err;
        if (workingModels.get(cacheKey) === model) workingModels.delete(cacheKey);
        attempts.push(`${model}: ${timeout.signal.aborted ? `no response within ${settings.timeoutMs / 1000}s` : (err as Error).message}`);
        continue;
      }
      clearTimeout(timer);

      if (res.ok && res.body) {
        workingModels.set(cacheKey, model);
        attempts.push(`${model}: ok`);
        return { response: res, model, tier, attempts };
      }

      const message = extractErrorMessage(await res.text().catch(() => ""), res.status);
      if (res.status === 401 || res.status === 403) {
        throw new ApiError("The API key was rejected by NVIDIA. Check it in Settings → API key.", 401, "bad_key");
      }
      attempts.push(`${model}: HTTP ${res.status} ${message}`);
      if (workingModels.get(cacheKey) === model) workingModels.delete(cacheKey);
      if (isModelGone(res.status, message) || res.status === 429 || res.status >= 500) continue;
      throw new ApiError(message, 502);
    }
    return null;
  }

  const configured = getModelTiers()[tier];
  const first = await attempt(orderCandidates(configured, workingModels.get(cacheKey)));
  if (first) return first;

  const fallback = (await discoverModels(url, apiKey, opts.signal))
    .filter((m) => !configured.includes(m))
    .sort((a, b) => tierScore(b, tier) - tierScore(a, tier))
    .slice(0, 6);
  const second = await attempt(fallback);
  if (second) return second;

  const rateLimited = attempts.some((a) => /HTTP 429/.test(a));
  throw new ApiError(
    rateLimited
      ? "NVIDIA is rate limiting this key right now. Wait a minute and try again."
      : `No ${tier} model responded.\n${attempts.join("\n")}`,
    rateLimited ? 429 : 502,
    rateLimited ? "upstream_rate_limited" : "no_model",
  );
}
