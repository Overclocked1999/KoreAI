/**
 * The live model list for each provider and key, cached for a few minutes,
 * with health attached. For the NVIDIA server key it also runs a light
 * probe (one tiny request per known model) at most every PROBE_TTL, so
 * models that exist on paper but do not answer get hidden.
 */

import { createHash } from "node:crypto";
import { buildCatalog, describeModel, KNOWN_NVIDIA, type ModelInfo, type ProviderId } from "../catalog";
import { healthStore, isModelGone } from "../health";
import { fromOpenAI, SSEParser, ThinkSplitter } from "../stream";
import { buildChatRequest, listModels, PROVIDERS } from "./providers";

const LIST_TTL = 10 * 60 * 1000;
const PROBE_TTL = 20 * 60 * 1000;

const fingerprint = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 16);
const lists = new Map<string, { at: number; models: ModelInfo[]; live: boolean }>();
let lastProbe = 0;
let probing: Promise<void> | null = null;

export async function getModels(provider: ProviderId, key: string): Promise<{ models: ModelInfo[]; live: boolean }> {
  const cacheKey = `${provider}:${fingerprint(key)}`;
  const hit = lists.get(cacheKey);
  let entry = hit && Date.now() - hit.at < LIST_TTL ? hit : undefined;
  if (!entry) {
    try {
      entry = { at: Date.now(), models: buildCatalog(provider, await listModels(provider, key)), live: true };
    } catch (err) {
      if (provider !== "nvidia") throw err;
      // NVIDIA's list is down: fall back to the models we know, for a short while.
      entry = { at: Date.now() - LIST_TTL + 60_000, models: Object.keys(KNOWN_NVIDIA).map((id) => describeModel("nvidia", id)), live: false };
    }
    lists.set(cacheKey, entry);
    if (lists.size > 500) lists.delete(lists.keys().next().value!);
  }
  const health = healthStore();
  return { models: entry.models.map((m) => ({ ...m, health: health.status(m.key), speed: health.measured(m.key) })), live: entry.live };
}

/** Probe the NVIDIA models with the server key. Runs in the background. */
export function maybeProbe(key: string, models: ModelInfo[]): Promise<void> | undefined {
  if (probing || Date.now() - lastProbe < PROBE_TTL || process.env.KORE_PROBE === "off") return;
  lastProbe = Date.now();
  // Every listed model, known ones first, capped so a long list can't flood the key.
  const targets = models.filter((m) => m.provider === "nvidia").slice(0, 30);
  probing = Promise.all(targets.map((m) => probeOne(m, key))).then(
    () => {
      probing = null;
    },
    () => {
      probing = null;
    },
  );
  return probing;
}

/**
 * One probe: a short streamed reply, timed. Records time to first token and
 * output tokens per second, so slow models can be told apart from dead ones.
 */
async function probeOne(m: ModelInfo, key: string) {
  const health = healthStore();
  const started = Date.now();
  const { url, init } = buildChatRequest("nvidia", m.id, key, [{ role: "user", content: "Count from 1 to 60, numbers separated by single spaces, nothing else." }], {
    system: "",
    thinking: false,
    thinkingSwitch: m.thinkingSwitch,
  });
  const body = JSON.parse(String(init.body));
  body.max_tokens = 200;
  try {
    const res = await fetch(url, { ...init, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      if (res.status !== 429) health.failure(m.key, { gone: isModelGone(res.status, text), hard: true });
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SSEParser();
    const think = new ThinkSplitter();
    let first = 0;
    let chars = 0;
    let outTokens: number | undefined;
    for (;;) {
      const { done, value } = await reader.read();
      const raws = done ? parser.flush() : parser.push(decoder.decode(value, { stream: true }));
      for (const raw of raws) {
        for (const e of fromOpenAI(raw, think)) {
          if ((e.t === "text" || e.t === "reasoning") && e.v) {
            if (!first) first = Date.now();
            chars += e.v.length;
          }
          if (e.t === "usage" && e.out) outTokens = e.out;
        }
      }
      if (done) break;
    }
    if (!first) {
      health.failure(m.key);
      return;
    }
    const end = Date.now();
    const tokens = outTokens ?? Math.max(1, Math.round(chars / 3.5));
    const genMs = Math.max(1, end - first);
    health.success(m.key, first - started, end, tokens > 5 ? (tokens * 1000) / genMs : undefined);
  } catch {
    health.failure(m.key);
  }
}

export const providerBase = (p: ProviderId) => PROVIDERS[p].base;
