/**
 * Streaming: every provider's server-sent events are turned into one small
 * event format before they reach the browser, so the client does not care
 * whether a reply came from NVIDIA, OpenAI, OpenRouter, Groq or Anthropic.
 */

export type Source = { title: string; url: string };

export type StreamEvent =
  | { t: "meta"; model: string; provider: string; tier?: string; reason?: string }
  | { t: "text"; v: string }
  | { t: "reasoning"; v: string }
  | { t: "sources"; v: Source[] }
  | { t: "usage"; in?: number; out?: number }
  | { t: "error"; v: string }
  | { t: "done" };

export const encodeEvent = (e: StreamEvent) => `data: ${JSON.stringify(e)}\n\n`;

export type RawSSE = { event?: string; data: string };

/** Splits a byte stream of SSE text into `event:` / `data:` records. */
export class SSEParser {
  private buf = "";
  private event: string | undefined;
  private data: string[] = [];

  push(chunk: string): RawSSE[] {
    this.buf += chunk;
    const out: RawSSE[] = [];
    const lines = this.buf.split(/\r?\n/);
    this.buf = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (this.data.length) out.push({ event: this.event, data: this.data.join("\n") });
        this.event = undefined;
        this.data = [];
      } else if (line.startsWith("event:")) {
        this.event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        this.data.push(line.slice(5).replace(/^ /, ""));
      }
    }
    return out;
  }

  /** Whatever is left when the stream ends without a blank line. */
  flush(): RawSSE[] {
    const out = this.push("\n\n");
    this.buf = "";
    return out;
  }
}

/**
 * Some models write their reasoning into the answer between <think> tags.
 * This moves it to the reasoning channel, even when a tag is split across
 * chunks. Only a <think> block at the very start of the answer counts.
 */
export class ThinkSplitter {
  private mode: "start" | "think" | "after" | "answer" = "start";
  private pending = "";

  push(text: string): StreamEvent[] {
    const out: StreamEvent[] = [];
    let s = this.pending + text;
    this.pending = "";
    while (s) {
      if (this.mode === "start") {
        const t = s.trimStart();
        if (t.startsWith("<think>")) {
          this.mode = "think";
          s = t.slice(7);
          continue;
        }
        if (!t || "<think>".startsWith(t)) {
          this.pending = s;
          return out;
        }
        this.mode = "answer";
        s = t;
        continue;
      }
      if (this.mode === "think") {
        const i = s.indexOf("</think>");
        if (i === -1) {
          const keep = partialSuffix(s, "</think>");
          add(out, "reasoning", s.slice(0, s.length - keep));
          this.pending = s.slice(s.length - keep);
          return out;
        }
        add(out, "reasoning", s.slice(0, i));
        s = s.slice(i + 8);
        this.mode = "after";
        continue;
      }
      if (this.mode === "after") {
        const t = s.trimStart();
        if (!t) return out;
        this.mode = "answer";
        s = t;
        continue;
      }
      add(out, "text", s);
      return out;
    }
    return out;
  }

  flush(): StreamEvent[] {
    const out: StreamEvent[] = [];
    if (this.pending) add(out, this.mode === "think" ? "reasoning" : "text", this.mode === "start" ? this.pending.trimStart() : this.pending);
    this.pending = "";
    return out;
  }
}

function partialSuffix(s: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) if (tag.startsWith(s.slice(-k))) return k;
  return 0;
}

function add(out: StreamEvent[], t: "text" | "reasoning", v: string) {
  if (!v) return;
  const last = out[out.length - 1];
  if (last && last.t === t) last.v += v;
  else out.push({ t, v });
}

const errText = (e: unknown): string =>
  typeof e === "string" ? e : ((e as { message?: string })?.message ?? JSON.stringify(e));

/** One OpenAI-style chunk (NVIDIA, OpenAI, OpenRouter, Groq). */
export function fromOpenAI(raw: RawSSE, think: ThinkSplitter): StreamEvent[] {
  if (raw.data === "[DONE]") return [];
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(raw.data);
  } catch {
    return [];
  }
  if (json.error) return [{ t: "error", v: errText(json.error) }];
  const out: StreamEvent[] = [];
  const choice = (json.choices as { delta?: Record<string, unknown> }[] | undefined)?.[0];
  const delta = choice?.delta ?? {};
  const r = delta.reasoning_content ?? delta.reasoning;
  if (typeof r === "string" && r) out.push({ t: "reasoning", v: r });
  if (typeof delta.content === "string" && delta.content) out.push(...think.push(delta.content));
  const usage = json.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
  if (usage) out.push({ t: "usage", in: usage.prompt_tokens, out: usage.completion_tokens });
  return out;
}

/** One Anthropic Messages API event. */
export function fromAnthropic(raw: RawSSE): StreamEvent[] {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(raw.data);
  } catch {
    return [];
  }
  const type = (json.type as string) ?? raw.event;
  if (type === "error") return [{ t: "error", v: errText(json.error) }];
  if (type === "content_block_delta") {
    const d = json.delta as { type?: string; text?: string; thinking?: string } | undefined;
    if (d?.type === "text_delta" && d.text) return [{ t: "text", v: d.text }];
    if (d?.type === "thinking_delta" && d.thinking) return [{ t: "reasoning", v: d.thinking }];
  }
  if (type === "message_start") {
    const u = (json.message as { usage?: { input_tokens?: number } })?.usage;
    if (u?.input_tokens) return [{ t: "usage", in: u.input_tokens }];
  }
  if (type === "message_delta") {
    const u = json.usage as { output_tokens?: number } | undefined;
    if (u?.output_tokens) return [{ t: "usage", out: u.output_tokens }];
  }
  return [];
}

/** Client side: parse our own event stream. */
export function parseEvents(parser: SSEParser, chunk: string): StreamEvent[] {
  const out: StreamEvent[] = [];
  for (const raw of parser.push(chunk)) {
    try {
      out.push(JSON.parse(raw.data) as StreamEvent);
    } catch {
      /* ignore malformed */
    }
  }
  return out;
}
