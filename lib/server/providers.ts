/**
 * Upstream providers. The base URLs are fixed here and never taken from the
 * request, so a visitor's key can only ever be sent to the provider it is for.
 */

import type { ProviderId, RawModel } from "../catalog";

export type InMessage = { role: "user" | "assistant"; content: string; images?: string[] };

type Provider = {
  base: string;
  kind: "openai" | "anthropic";
};

function nvidiaBase(): string {
  const env = process.env.NVIDIA_API_BASE || process.env.NVIDIA_API_URL?.replace(/\/chat\/completions\/?$/, "");
  return (env || "https://integrate.api.nvidia.com/v1").replace(/\/$/, "");
}

export const serverNvidiaKey = () => process.env.NVIDIA_API_KEY || process.env.QWEN_API_KEY || undefined;

export const PROVIDERS: Record<ProviderId, Provider> = {
  nvidia: { base: nvidiaBase(), kind: "openai" },
  openai: { base: "https://api.openai.com/v1", kind: "openai" },
  openrouter: { base: "https://openrouter.ai/api/v1", kind: "openai" },
  groq: { base: "https://api.groq.com/openai/v1", kind: "openai" },
  anthropic: { base: "https://api.anthropic.com/v1", kind: "anthropic" },
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code = "upstream_error",
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function authHeaders(provider: ProviderId, key: string): Record<string, string> {
  if (provider === "anthropic") return { "x-api-key": key, "anthropic-version": "2023-06-01" };
  const h: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (provider === "openrouter") {
    h["HTTP-Referer"] = process.env.KORE_PUBLIC_URL || "https://kore-ai-lake.vercel.app";
    h["X-Title"] = "KoreAI";
  }
  return h;
}

export type ChatOptions = {
  system: string;
  thinking: boolean;
  thinkingSwitch?: boolean;
  heavy?: boolean;
};

function dataUrlParts(url: string): { mime: string; data: string } | null {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(url);
  return m ? { mime: m[1], data: m[2] } : null;
}

/** Build the upstream HTTP request for one chat completion. */
export function buildChatRequest(provider: ProviderId, model: string, key: string, messages: InMessage[], opts: ChatOptions): { url: string; init: RequestInit } {
  const p = PROVIDERS[provider];
  if (p.kind === "anthropic") {
    const body: Record<string, unknown> = {
      model,
      stream: true,
      max_tokens: opts.thinking ? 16_000 : 8_192,
      system: opts.system || undefined,
      messages: messages.map((m) => ({
        role: m.role,
        content: [
          ...(m.images ?? [])
            .map(dataUrlParts)
            .filter((x): x is { mime: string; data: string } => !!x)
            .map((img) => ({ type: "image", source: { type: "base64", media_type: img.mime, data: img.data } })),
          { type: "text", text: m.content || " " },
        ],
      })),
    };
    if (opts.thinking) body.thinking = { type: "enabled", budget_tokens: 6_000 };
    return {
      url: `${p.base}/messages`,
      init: { method: "POST", headers: { ...authHeaders(provider, key), "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) },
    };
  }

  const body: Record<string, unknown> = {
    model,
    stream: true,
    messages: [
      ...(opts.system ? [{ role: "system", content: opts.system }] : []),
      ...messages.map((m) =>
        m.images?.length
          ? { role: m.role, content: [{ type: "text", text: m.content }, ...m.images.map((url) => ({ type: "image_url", image_url: { url } }))] }
          : { role: m.role, content: m.content },
      ),
    ],
  };
  if (provider === "nvidia") {
    body.max_tokens = opts.heavy ? 16_384 : 8_192;
    if (opts.thinkingSwitch) body.chat_template_kwargs = { enable_thinking: opts.thinking };
  } else {
    body.stream_options = { include_usage: true };
  }
  if (opts.thinking && provider === "openrouter") body.reasoning = { effort: "medium" };
  return {
    url: `${p.base}/chat/completions`,
    init: { method: "POST", headers: { ...authHeaders(provider, key), "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) },
  };
}

export function extractErrorMessage(body: string, status: number): string {
  try {
    const json = JSON.parse(body);
    const msg = json?.error?.message ?? (typeof json?.error === "string" ? json.error : null) ?? json?.detail ?? json?.message;
    if (msg) return typeof msg === "string" ? msg : JSON.stringify(msg);
  } catch {
    /* not JSON */
  }
  return body.trim().slice(0, 300) || `The provider returned HTTP ${status}.`;
}

/** Ask a provider which models a key can use. */
export async function listModels(provider: ProviderId, key: string, signal?: AbortSignal): Promise<RawModel[]> {
  const res = await fetch(`${PROVIDERS[provider].base}/models${provider === "anthropic" ? "?limit=100" : ""}`, {
    headers: authHeaders(provider, key),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) throw new ApiError("The provider rejected this key.", 401, "bad_key");
  if (!res.ok) throw new ApiError(extractErrorMessage(await res.text().catch(() => ""), res.status), 502);
  const json = (await res.json()) as { data?: Record<string, unknown>[] };
  return (json.data ?? []).map((m) => {
    const modalities = (m.architecture as { input_modalities?: string[] } | undefined)?.input_modalities;
    return {
      id: String(m.id ?? ""),
      name: typeof m.display_name === "string" ? m.display_name : typeof m.name === "string" && provider === "openrouter" ? m.name.replace(/^[^:]+:\s*/, "") : undefined,
      vision: Array.isArray(modalities) ? modalities.includes("image") : undefined,
    };
  });
}

export const looksLikeKey = (key: string) => /^[A-Za-z0-9_\-.]{16,400}$/.test(key);
