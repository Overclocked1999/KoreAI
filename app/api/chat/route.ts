/**
 * POST /api/chat: streams one reply.
 *
 * Body: { model: "auto" | "provider:model-id", messages, system?, thinking?, search? }
 * Headers:
 *   x-kore-key         the visitor's own key for the chosen provider (never stored or logged)
 *   x-kore-search-key  the visitor's own Tavily or Brave key, when search is on
 *
 * Without a visitor key, NVIDIA models use the server key under a per-IP limit.
 * The reply is a stream of small JSON events (see lib/stream.ts).
 */

import { classifyText } from "@/lib/classify";
import { autoCandidates, describeModel, parseModelKey, PROVIDER_NAMES, type ProviderId, type Tier } from "@/lib/catalog";
import { healthStore, isModelGone } from "@/lib/health";
import { clientIp, serverKeyLimiter } from "@/lib/ratelimit";
import { after } from "next/server";
import { getModels, maybeProbe } from "@/lib/server/models";
import { ApiError, buildChatRequest, extractErrorMessage, looksLikeKey, PROVIDERS, serverNvidiaKey } from "@/lib/server/providers";
import { searchContext, webSearch, type SearchHit } from "@/lib/server/search";
import { encodeEvent, fromAnthropic, fromOpenAI, SSEParser, ThinkSplitter, type StreamEvent } from "@/lib/stream";
import { validateChatRequest } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

const HEADER_TIMEOUT: Record<Tier | "manual", number> = { light: 20_000, medium: 30_000, heavy: 60_000, manual: 90_000 };

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Request body must be valid JSON.", code: "bad_request" }, 400);
  }
  const parsed = validateChatRequest(body);
  if (!parsed.ok) return json({ error: parsed.error, code: "bad_request" }, 400);
  const { model, messages, system, thinking, search } = parsed.value;

  const isAuto = model === "auto";
  const target = isAuto ? null : parseModelKey(model)!;
  const provider: ProviderId = target?.provider ?? "nvidia";

  // ── key ──────────────────────────────────────────────
  const clientKey = req.headers.get("x-kore-key")?.trim() || "";
  const rateHeaders: Record<string, string> = {};
  let apiKey = clientKey;
  if (clientKey && !looksLikeKey(clientKey)) return json({ error: `That ${PROVIDER_NAMES[provider]} key doesn't look right. Check it in Settings.`, code: "bad_key" }, 400);
  if (!clientKey) {
    const serverKey = provider === "nvidia" ? serverNvidiaKey() : undefined;
    if (!serverKey) {
      return json({ error: `Add your ${PROVIDER_NAMES[provider]} key in Settings → Models & keys to use this model.`, code: "no_key" }, 401);
    }
    const limit = serverKeyLimiter().check(clientIp(req.headers));
    rateHeaders["X-RateLimit-Limit"] = String(limit.limit);
    rateHeaders["X-RateLimit-Remaining"] = String(limit.remaining);
    if (!limit.ok) {
      const wait = Math.ceil(limit.resetMs / 1000);
      return json(
        {
          error: `Free limit reached. Try again in ${wait >= 60 ? `${Math.ceil(wait / 60)} min` : `${wait}s`}, or add your own free NVIDIA key in Settings for unlimited use.`,
          code: "rate_limited",
          retryAfter: wait,
        },
        429,
        { ...rateHeaders, "Retry-After": String(wait) },
      );
    }
    apiKey = serverKey;
  }

  // ── which models to try ──────────────────────────────
  const last = messages[messages.length - 1];
  const needsVision = messages.some((m) => m.images?.length);
  const route = isAuto ? classifyText(last.content) : { tier: "medium" as Tier, reason: "manual" };
  let candidates: string[];
  if (isAuto) {
    const { models } = await getModels("nvidia", apiKey);
    if (!clientKey) {
      const probe = maybeProbe(apiKey, models);
      if (probe) after(probe);
    }
    candidates = autoCandidates(route.tier, models, needsVision);
    if (!candidates.length) return json({ error: "No NVIDIA model is answering right now. Pick another model or try again in a few minutes.", code: "no_model" }, 503, rateHeaders);
  } else {
    candidates = [target!.id];
  }

  // ── optional web search ──────────────────────────────
  let hits: SearchHit[] = [];
  let searchNote = "";
  if (search) {
    const searchKey = req.headers.get("x-kore-search-key")?.trim() || (search === "tavily" ? process.env.TAVILY_API_KEY : process.env.BRAVE_API_KEY);
    if (!searchKey) return json({ error: "Add a Tavily or Brave Search key in Settings → Web search to use search.", code: "no_search_key" }, 400, rateHeaders);
    try {
      hits = await webSearch(search, searchKey, last.content, req.signal);
    } catch (err) {
      searchNote = (err as Error).message;
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const fullSystem = [system, searchContext(hits, today)].filter(Boolean).join("\n\n");

  // ── call the provider, falling through on dead models ─
  const health = healthStore();
  const attempts: string[] = [];
  const timeoutMs = isAuto ? HEADER_TIMEOUT[route.tier] : HEADER_TIMEOUT.manual;

  for (const id of candidates) {
    const info = describeModel(provider, id);
    let useThinking = thinking;
    for (let retry = 0; retry < 2; retry++) {
      const { url, init } = buildChatRequest(provider, id, apiKey, messages, { system: fullSystem, thinking: useThinking, thinkingSwitch: info.thinkingSwitch, heavy: route.tier === "heavy" });
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), timeoutMs);
      const started = Date.now();
      let res: Response;
      try {
        res = await fetch(url, { ...init, signal: AbortSignal.any([req.signal, timeout.signal]) });
      } catch (err) {
        clearTimeout(timer);
        if (req.signal.aborted) return new Response(null, { status: 499 });
        health.failure(info.key);
        attempts.push(`${info.name}: ${timeout.signal.aborted ? `no answer within ${timeoutMs / 1000}s` : (err as Error).message}`);
        break;
      }
      clearTimeout(timer);

      if (res.ok && res.body) {
        return streamReply(res.body, {
          kind: PROVIDERS[provider].kind,
          meta: { t: "meta", model: info.name, provider: PROVIDER_NAMES[provider], tier: isAuto ? route.tier : undefined, reason: isAuto ? route.reason : undefined },
          hits,
          searchNote,
          started,
          onFirstToken: (ms) => health.success(info.key, ms),
          onDone: (tps) => health.speed(info.key, tps),
          headers: { ...rateHeaders, "X-Kore-Model": info.key, "X-Kore-Key": clientKey ? "own" : "server" },
        });
      }

      const message = extractErrorMessage(await res.text().catch(() => ""), res.status);
      if (res.status === 401 || res.status === 403) {
        const err = new ApiError(`${PROVIDER_NAMES[provider]} rejected the API key. Check it in Settings → Models & keys.`, 401, "bad_key");
        return json({ error: err.message, code: err.code }, 401, rateHeaders);
      }
      // Anthropic models without extended thinking: retry once without it.
      if (provider === "anthropic" && useThinking && res.status === 400 && /thinking/i.test(message)) {
        useThinking = false;
        continue;
      }
      const gone = isModelGone(res.status, message);
      if (res.status !== 429) health.failure(info.key, { gone });
      attempts.push(`${info.name}: ${message}`);
      if (isAuto && (gone || res.status === 429 || res.status >= 500)) break;
      return json({ error: `${info.name}: ${message}`, code: res.status === 429 ? "upstream_rate_limited" : "upstream_error" }, res.status === 429 ? 429 : 502, rateHeaders);
    }
  }

  const limited = attempts.some((a) => /rate|429|too many/i.test(a));
  return json(
    {
      error: limited ? "NVIDIA is rate limiting this key right now. Wait a minute and try again." : `No model answered.\n${attempts.join("\n")}`,
      code: limited ? "upstream_rate_limited" : "no_model",
    },
    limited ? 429 : 502,
    rateHeaders,
  );
}

type StreamOpts = {
  kind: "openai" | "anthropic";
  meta: StreamEvent;
  hits: SearchHit[];
  searchNote: string;
  started: number;
  onFirstToken: (ms: number) => void;
  onDone: (tokensPerSecond: number) => void;
  headers: Record<string, string>;
};

function streamReply(upstream: ReadableStream<Uint8Array>, o: StreamOpts): Response {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const parser = new SSEParser();
  const think = new ThinkSplitter();
  let first = true;
  let firstAt = 0;
  let chars = 0;
  let outTokens: number | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(encodeEvent(o.meta)));
      if (o.hits.length) controller.enqueue(encoder.encode(encodeEvent({ t: "sources", v: o.hits.map(({ title, url }) => ({ title, url })) })));
      if (o.searchNote) controller.enqueue(encoder.encode(encodeEvent({ t: "error", v: `Search failed: ${o.searchNote} Answering without it.` })));
    },
    async pull(controller) {
      const send = (events: StreamEvent[]) => {
        for (const e of events) {
          if (e.t === "text" || e.t === "reasoning") {
            if (first) {
              first = false;
              firstAt = Date.now();
              o.onFirstToken(firstAt - o.started);
            }
            chars += e.v.length;
          }
          if (e.t === "usage" && e.out) outTokens = e.out;
          controller.enqueue(encoder.encode(encodeEvent(e)));
        }
      };
      try {
        const { done, value } = await reader.read();
        const raws = done ? parser.flush() : parser.push(decoder.decode(value, { stream: true }));
        for (const raw of raws) send(o.kind === "anthropic" ? fromAnthropic(raw) : fromOpenAI(raw, think));
        if (done) {
          send(think.flush());
          const tokens = outTokens ?? Math.round(chars / 3.5);
          // Only replies long enough to say something about speed.
          if (firstAt && tokens >= 40) o.onDone((tokens * 1000) / Math.max(1, Date.now() - firstAt));
          controller.enqueue(encoder.encode(encodeEvent({ t: "done" })));
          controller.close();
        }
      } catch (err) {
        controller.enqueue(encoder.encode(encodeEvent({ t: "error", v: `The stream was interrupted: ${(err as Error).message}` })));
        controller.close();
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      ...o.headers,
    },
  });
}
