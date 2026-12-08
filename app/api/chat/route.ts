/**
 * POST /api/chat: streaming proxy to the NVIDIA Inference API.
 *
 * Body: { messages, tier?, thinking?, temperature? }
 * Optional header `x-kore-key`: the visitor's own NVIDIA key. When present it
 * is used for this request only (never stored or logged) and no rate limit
 * applies. Otherwise the server key is used, rate limited per IP.
 */

import { resolveTier } from "@/lib/classify";
import { clientIp, serverKeyLimiter } from "@/lib/ratelimit";
import { ApiError, routeChat, serverApiKey } from "@/lib/router";
import { looksLikeNvidiaKey, validateChatRequest } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Request body must be valid JSON.", code: "bad_request" }, 400);
  }

  const parsed = validateChatRequest(body);
  if (!parsed.ok) return json({ error: parsed.error, code: "bad_request" }, 400);
  const { messages, tier: requested, thinking, temperature } = parsed.value;

  const clientKey = req.headers.get("x-kore-key")?.trim();
  let apiKey: string;
  const rateHeaders: Record<string, string> = {};

  if (clientKey) {
    if (!looksLikeNvidiaKey(clientKey)) {
      return json({ error: "That doesn't look like an NVIDIA API key (it should start with nvapi-).", code: "bad_key" }, 400);
    }
    apiKey = clientKey;
  } else {
    const key = serverApiKey();
    if (!key) {
      return json({ error: "No API key available. Add your NVIDIA key in Settings → API key.", code: "no_key" }, 401);
    }
    const limit = serverKeyLimiter().check(clientIp(req.headers));
    rateHeaders["X-RateLimit-Limit"] = String(limit.limit);
    rateHeaders["X-RateLimit-Remaining"] = String(limit.remaining);
    if (!limit.ok) {
      const wait = Math.ceil(limit.resetMs / 1000);
      return json(
        {
          error: `Demo limit reached. Try again in ${wait >= 60 ? `${Math.ceil(wait / 60)} min` : `${wait}s`}, or add your own free NVIDIA key in Settings → API key for unlimited use.`,
          code: "rate_limited",
          retryAfter: wait,
        },
        429,
        { ...rateHeaders, "Retry-After": String(wait) },
      );
    }
    apiKey = key;
  }

  const route = resolveTier(requested, messages);

  try {
    const result = await routeChat(messages, { tier: route.tier, apiKey, thinking, temperature, signal: req.signal });
    return new Response(result.response.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "X-Kore-Tier": result.tier,
        "X-Kore-Reason": route.reason,
        "X-Kore-Model": result.model,
        "X-Kore-Key": clientKey ? "own" : "server",
        ...rateHeaders,
      },
    });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return new Response(null, { status: 499 });
    if (err instanceof ApiError) return json({ error: err.message, code: err.code }, err.status, rateHeaders);
    console.error("[kore] unexpected error", err);
    return json({ error: "Unexpected server error.", code: "server_error" }, 500, rateHeaders);
  }
}
