/** Request validation for /api/chat. Pure, so it can be unit tested. */

import type { TierRequest } from "./classify";

export const LIMITS = {
  maxMessages: 120,
  maxTotalChars: 200_000,
  maxMessageChars: 120_000,
} as const;

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ChatRequest = {
  messages: ChatMessage[];
  tier: TierRequest;
  thinking: boolean;
  temperature?: number;
};

export type Validation = { ok: true; value: ChatRequest } | { ok: false; error: string };

const ROLES = new Set(["system", "user", "assistant"]);
const TIERS = new Set(["auto", "light", "medium", "heavy"]);

export function validateChatRequest(body: unknown): Validation {
  if (!body || typeof body !== "object") return { ok: false, error: "Request body must be a JSON object." };
  const b = body as Record<string, unknown>;

  if (!Array.isArray(b.messages) || b.messages.length === 0) {
    return { ok: false, error: "`messages` must be a non-empty array." };
  }
  if (b.messages.length > LIMITS.maxMessages) {
    return { ok: false, error: `Too many messages (max ${LIMITS.maxMessages}). Start a new chat.` };
  }

  let total = 0;
  const messages: ChatMessage[] = [];
  for (const [i, m] of b.messages.entries()) {
    if (!m || typeof m !== "object") return { ok: false, error: `Message ${i} is not an object.` };
    const { role, content } = m as Record<string, unknown>;
    if (typeof role !== "string" || !ROLES.has(role)) return { ok: false, error: `Message ${i} has an invalid role.` };
    if (typeof content !== "string") return { ok: false, error: `Message ${i} content must be a string.` };
    if (role === "system" && i !== 0) return { ok: false, error: "Only the first message may be a system message." };
    if (content.length > LIMITS.maxMessageChars) {
      return { ok: false, error: `Message ${i} is too long (max ${LIMITS.maxMessageChars.toLocaleString("en-US")} characters).` };
    }
    total += content.length;
    messages.push({ role: role as ChatMessage["role"], content });
  }
  if (total > LIMITS.maxTotalChars) {
    return { ok: false, error: `Conversation is too long (max ${LIMITS.maxTotalChars.toLocaleString("en-US")} characters). Start a new chat or remove attachments.` };
  }
  if (!messages.some((m) => m.role === "user")) return { ok: false, error: "At least one user message is required." };

  const tierRaw = String(b.tier ?? "auto").toLowerCase();
  if (!TIERS.has(tierRaw)) return { ok: false, error: "`tier` must be auto, light, medium or heavy." };

  let temperature: number | undefined;
  if (b.temperature !== undefined) {
    const t = Number(b.temperature);
    if (!Number.isFinite(t) || t < 0 || t > 1.5) return { ok: false, error: "`temperature` must be between 0 and 1.5." };
    temperature = t;
  }

  return {
    ok: true,
    value: { messages, tier: tierRaw as TierRequest, thinking: b.thinking === true, temperature },
  };
}

/** NVIDIA keys look like `nvapi-` followed by URL-safe characters. */
export function looksLikeNvidiaKey(key: string): boolean {
  return /^nvapi-[A-Za-z0-9_-]{20,}$/.test(key);
}
