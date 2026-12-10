/** Request validation for /api/chat. Pure, so it can be unit tested. */

import { parseModelKey } from "./catalog";

export const LIMITS = {
  maxMessages: 200,
  maxTotalChars: 400_000,
  maxMessageChars: 150_000,
  maxSystemChars: 60_000,
  maxImages: 8,
  maxImageBytes: 3_500_000,
} as const;

export type ChatMessage = { role: "user" | "assistant"; content: string; images?: string[] };

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  system: string;
  thinking: boolean;
  search: "tavily" | "brave" | null;
};

export type Validation = { ok: true; value: ChatRequest } | { ok: false; error: string };

const IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function validateChatRequest(body: unknown): Validation {
  if (!body || typeof body !== "object") return { ok: false, error: "Request body must be a JSON object." };
  const b = body as Record<string, unknown>;

  const model = typeof b.model === "string" ? b.model : "auto";
  if (model !== "auto" && !parseModelKey(model)) return { ok: false, error: "Unknown model." };

  if (!Array.isArray(b.messages) || b.messages.length === 0) return { ok: false, error: "`messages` must be a non-empty array." };
  if (b.messages.length > LIMITS.maxMessages) return { ok: false, error: `Too many messages (max ${LIMITS.maxMessages}). Start a new chat.` };

  const system = typeof b.system === "string" ? b.system : "";
  if (system.length > LIMITS.maxSystemChars) return { ok: false, error: "Instructions and project files are too long." };

  let total = system.length;
  let images = 0;
  let imageBytes = 0;
  const messages: ChatMessage[] = [];
  for (const [i, m] of b.messages.entries()) {
    if (!m || typeof m !== "object") return { ok: false, error: `Message ${i} is not an object.` };
    const { role, content, images: imgs } = m as Record<string, unknown>;
    if (role !== "user" && role !== "assistant") return { ok: false, error: `Message ${i} has an invalid role.` };
    if (typeof content !== "string") return { ok: false, error: `Message ${i} content must be a string.` };
    if (content.length > LIMITS.maxMessageChars) return { ok: false, error: `Message ${i} is too long.` };
    total += content.length;
    const msg: ChatMessage = { role, content };
    if (imgs !== undefined) {
      if (!Array.isArray(imgs) || role !== "user") return { ok: false, error: `Message ${i} has invalid images.` };
      for (const img of imgs) {
        if (typeof img !== "string" || !IMAGE.test(img)) return { ok: false, error: "Images must be PNG, JPEG, WebP or GIF." };
        images++;
        imageBytes += img.length;
      }
      if (imgs.length) msg.images = imgs as string[];
    }
    messages.push(msg);
  }
  if (total > LIMITS.maxTotalChars) return { ok: false, error: "This conversation is too long. Start a new chat." };
  if (images > LIMITS.maxImages || imageBytes > LIMITS.maxImageBytes) return { ok: false, error: "Too many or too large images in this conversation." };
  if (messages[messages.length - 1].role !== "user") return { ok: false, error: "The last message must be from the user." };

  const search = b.search === "tavily" || b.search === "brave" ? b.search : null;
  return { ok: true, value: { model, messages, system, thinking: b.thinking === true, search } };
}
