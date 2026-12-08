/** Browser side of /api/chat: builds the request and reads the stream. */

import { estimateTokens, parseSSE, type Usage } from "./sse";
import { fileToContext } from "./files";
import type { Chat, FileItem, Memory, Project, ReplyMeta, Settings } from "./types";

export type ApiMessage = { role: "system" | "user" | "assistant"; content: string };

export class ChatError extends Error {
  constructor(message: string, public code = "error", public status = 0) {
    super(message);
  }
}

export function buildSystemPrompt(opts: { mode: "chat" | "build" | "review"; memories: Memory[]; project?: Project; settings: Settings }): string {
  const parts = [
    "You are KoreAI, a capable AI assistant for coding, research and everyday work.",
    "Be direct and accurate. Use Markdown: headings for long answers, fenced code blocks with a language tag for code.",
    "When asked for code, give complete, working code. Say so when you are unsure.",
  ];
  if (opts.mode === "build") parts.push("Mode: Build. The user wants an implementation. Plan briefly, then give concrete files and changes.");
  if (opts.mode === "review") parts.push("Mode: Review. Find bugs, security issues, performance problems and maintainability concerns. Order findings by severity and cite the exact code.");
  if (opts.project) {
    parts.push(`Project: ${opts.project.name}${opts.project.description ? ` — ${opts.project.description}` : ""}`);
    if (opts.project.instructions.trim()) parts.push(`Project instructions:\n${opts.project.instructions.trim()}`);
  }
  if (opts.settings.memoryEnabled && opts.memories.length) {
    parts.push(`Things the user asked you to remember:\n${opts.memories.slice(0, 25).map((m) => `- ${m.text}`).join("\n")}`);
  }
  if (opts.settings.displayName.trim()) parts.push(`The user's name is ${opts.settings.displayName.trim()}.`);
  return parts.join("\n\n");
}

/** Chat history → API messages, expanding attachments into context. */
export function buildApiMessages(system: string, history: Chat["messages"], files: FileItem[]): ApiMessage[] {
  const byId = new Map(files.map((f) => [f.id, f]));
  const out: ApiMessage[] = [{ role: "system", content: system }];
  for (const m of history) {
    if (m.error || (!m.content && !m.attachments?.length)) continue;
    let content = m.content;
    if (m.role === "user" && m.attachments?.length) {
      const blocks = m.attachments.map((id) => {
        const f = byId.get(id);
        return f ? fileToContext(f) : "[An attached file was deleted from the workspace.]";
      });
      content = `${content}\n\n${blocks.join("\n\n")}`.trim();
    }
    out.push({ role: m.role, content });
  }
  return out;
}

export type StreamHandlers = {
  onMeta: (meta: ReplyMeta, remaining?: number) => void;
  onDelta: (text: string, reasoning: string) => void;
};

export async function streamChat(
  body: { messages: ApiMessage[]; tier: string; thinking: boolean; temperature?: number },
  opts: { apiKey?: string; signal: AbortSignal } & StreamHandlers,
): Promise<{ text: string; reasoning: string; meta: ReplyMeta }> {
  const started = performance.now();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.apiKey?.trim()) headers["x-kore-key"] = opts.apiKey.trim();

  let res: Response;
  try {
    res = await fetch("/api/chat", { method: "POST", headers, body: JSON.stringify(body), signal: opts.signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ChatError("Couldn't reach the KoreAI server. Check your connection.", "network");
  }

  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status}).`;
    let code = "error";
    try {
      const data = await res.json();
      if (data?.error) message = String(data.error);
      if (data?.code) code = String(data.code);
    } catch {
      /* not JSON */
    }
    throw new ChatError(message, code, res.status);
  }
  if (!res.body) throw new ChatError("The server returned no stream.", "empty");

  const meta: ReplyMeta = {
    model: res.headers.get("x-kore-model") ?? undefined,
    tier: res.headers.get("x-kore-tier") ?? undefined,
    reason: res.headers.get("x-kore-reason") ?? undefined,
    key: (res.headers.get("x-kore-key") as ReplyMeta["key"]) ?? undefined,
  };
  const remainingHeader = res.headers.get("x-ratelimit-remaining");
  opts.onMeta(meta, remainingHeader ? Number(remainingHeader) : undefined);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let reasoning = "";
  let usage: Usage | undefined;

  const consume = (chunk: string) => {
    const parsed = parseSSE(chunk);
    buffer = parsed.rest;
    if (parsed.error) throw new ChatError(parsed.error, "stream_error");
    if (parsed.usage) usage = parsed.usage;
    const t = parsed.tokens.join("");
    const r = parsed.reasoning.join("");
    if (t || r) {
      if (meta.firstTokenMs === undefined) meta.firstTokenMs = Math.round(performance.now() - started);
      text += t;
      reasoning += r;
      opts.onDelta(text, reasoning);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    consume(buffer + decoder.decode(value, { stream: true }));
  }
  consume(buffer + decoder.decode() + "\n");

  meta.totalMs = Math.round(performance.now() - started);
  if (usage?.completionTokens) {
    meta.tokens = usage.completionTokens;
  } else if (text || reasoning) {
    meta.tokens = estimateTokens(text + reasoning);
    meta.tokensEstimated = true;
  }
  if (!text && !reasoning) throw new ChatError("The model returned an empty response. Try again or pick another tier.", "empty");
  return { text, reasoning, meta };
}

export function tokensPerSecond(meta?: ReplyMeta): number | undefined {
  if (!meta?.tokens || !meta.totalMs) return undefined;
  const streamMs = meta.totalMs - (meta.firstTokenMs ?? 0);
  return streamMs > 200 ? Math.round((meta.tokens / streamMs) * 1000) : undefined;
}

export function titleFrom(text: string): string {
  const clean = text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > 48 ? `${clean.slice(0, 48).trimEnd()}…` : clean || "New conversation";
}
