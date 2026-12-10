/** Browser side of /api/chat and /api/models. */

import { parseModelKey, type ModelInfo, type ProviderId } from "./catalog";
import { parseEvents, SSEParser, type StreamEvent } from "./stream";
import type { Attachment, Message, Project, Settings } from "./types";

export type OutMessage = { role: "user" | "assistant"; content: string; images?: string[] };

const IMAGE_BUDGET = 3_200_000;

/** Turn the visible branch into API messages: text files inlined, images kept for the newest messages that fit. */
export function toApiMessages(history: Message[]): OutMessage[] {
  let budget = IMAGE_BUDGET;
  const out: OutMessage[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === "assistant" && (m.error || !m.content)) continue;
    const files = (m.attachments ?? []).filter((a) => a.kind === "text");
    const imgs = (m.attachments ?? []).filter((a) => a.kind === "image");
    const kept: string[] = [];
    let dropped = 0;
    for (const img of imgs) {
      if (img.data.length <= budget) {
        kept.push(img.data);
        budget -= img.data.length;
      } else dropped++;
    }
    const fileText = files.map((f) => `<file name="${f.name}">\n${f.data}\n</file>`).join("\n\n");
    const note = dropped ? `\n[${dropped} earlier image${dropped > 1 ? "s" : ""} not resent]` : "";
    const content = [fileText, m.content].filter(Boolean).join("\n\n") + note;
    out.unshift(kept.length ? { role: m.role, content, images: kept } : { role: m.role, content });
  }
  // Providers want user/assistant to alternate: merge any repeats left by skipped replies.
  const merged: OutMessage[] = [];
  for (const m of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) {
      prev.content = `${prev.content}\n\n${m.content}`;
      if (m.images) prev.images = [...(prev.images ?? []), ...m.images];
    } else merged.push({ ...m });
  }
  while (merged.length && merged[0].role !== "user") merged.shift();
  return merged;
}

export function systemPrompt(settings: Settings, project?: Project): string {
  const now = new Date();
  const parts = [
    `You are KoreAI, a helpful assistant. Today is ${now.toDateString()}. Answer clearly and directly. Use Markdown. When you write a complete file or a longer program, put it in one fenced code block with its language, and put the file name as a comment on its first line (for example "# check_ipv6.py"). For diagrams use a mermaid code block; for a web page or visual, a single self-contained html code block.`,
  ];
  if (settings.instructions.trim()) parts.push(`About the user and how they like answers:\n${settings.instructions.trim()}`);
  if (project) {
    if (project.instructions.trim()) parts.push(`Project "${project.name}" instructions:\n${project.instructions.trim()}`);
    if (project.files.length) parts.push(`Project files:\n\n${project.files.map((f) => `<file name="${f.name}">\n${f.data}\n</file>`).join("\n\n")}`);
  }
  return parts.join("\n\n");
}

export type StreamHandlers = {
  onEvent: (e: StreamEvent) => void;
  onHeaders?: (h: Headers) => void;
};

export class ChatError extends Error {
  constructor(
    message: string,
    public code = "error",
  ) {
    super(message);
  }
}

export function keyFor(model: string, settings: Settings): string | undefined {
  const provider: ProviderId = model === "auto" ? "nvidia" : (parseModelKey(model)?.provider ?? "nvidia");
  return settings.keys[provider] || undefined;
}

export async function streamChat(
  body: { model: string; messages: OutMessage[]; system: string; thinking: boolean; search: "tavily" | "brave" | null },
  settings: Settings,
  signal: AbortSignal,
  h: StreamHandlers,
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = keyFor(body.model, settings);
  if (key) headers["x-kore-key"] = key;
  if (body.search && settings.searchKey) headers["x-kore-search-key"] = settings.searchKey;

  const res = await fetch("/api/chat", { method: "POST", headers, body: JSON.stringify(body), signal });
  h.onHeaders?.(res.headers);
  if (!res.ok || !res.body) {
    let msg = `Request failed (HTTP ${res.status}).`;
    let code = "error";
    try {
      const j = await res.json();
      msg = j.error ?? msg;
      code = j.code ?? code;
    } catch {
      /* not JSON */
    }
    throw new ChatError(msg, code);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SSEParser();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      for (const e of parseEvents(parser, "\n\n")) h.onEvent(e);
      break;
    }
    for (const e of parseEvents(parser, decoder.decode(value, { stream: true }))) h.onEvent(e);
  }
}

export type ModelList = { models: ModelInfo[]; live: boolean; serverKey?: boolean; error?: string; code?: string };

export async function fetchModels(provider: ProviderId, key?: string): Promise<ModelList> {
  const res = await fetch(`/api/models?provider=${provider}`, { headers: key ? { "x-kore-key": key } : {} });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { models: [], live: false, error: j.error ?? `HTTP ${res.status}`, code: j.code };
  return { models: j.models ?? [], live: !!j.live, serverKey: j.serverKey, error: j.error, code: j.code };
}

/** Read a picked or pasted file: images are shrunk to at most 1600 px, text files read as text. */
export async function readAttachment(file: File, id: string): Promise<Attachment> {
  if (file.type.startsWith("image/")) {
    const data = await shrinkImage(file, 1600, 0.85);
    return { id, kind: "image", name: file.name || "image.jpg", size: Math.round((data.length * 3) / 4), data };
  }
  if (file.size > 400_000) throw new Error(`${file.name} is too large (max 400 KB for text files).`);
  const text = await file.text();
  if (/\u0000/.test(text.slice(0, 4000))) throw new Error(`${file.name} doesn't look like a text file.`);
  return { id, kind: "text", name: file.name, size: file.size, data: text };
}

async function shrinkImage(file: File, max: number, quality: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const png = file.type === "image/png" && w * h < 600_000;
  return canvas.toDataURL(png ? "image/png" : "image/jpeg", quality);
}
