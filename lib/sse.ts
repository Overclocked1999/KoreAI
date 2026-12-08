/**
 * Incremental parser for OpenAI-style server-sent events.
 * Feed it chunks of text; it returns answer tokens, reasoning tokens
 * (`reasoning_content` or `reasoning`), usage when the upstream sends it,
 * and the trailing partial line to carry into the next call.
 */

export type Usage = { promptTokens?: number; completionTokens?: number };

export type SSEResult = {
  tokens: string[];
  reasoning: string[];
  rest: string;
  done: boolean;
  usage?: Usage;
  error?: string;
};

export function parseSSE(buffer: string): SSEResult {
  const lines = buffer.split(/\r?\n/);
  const rest = lines.pop() ?? "";
  const tokens: string[] = [];
  const reasoning: string[] = [];
  let done = false;
  let error: string | undefined;
  let usage: Usage | undefined;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    try {
      const json = JSON.parse(data);
      if (json?.error) {
        error = typeof json.error === "string" ? json.error : json.error.message || JSON.stringify(json.error);
        continue;
      }
      const delta = json?.choices?.[0]?.delta ?? {};
      if (typeof delta.content === "string" && delta.content) tokens.push(delta.content);
      const r = delta.reasoning_content ?? delta.reasoning;
      if (typeof r === "string" && r) reasoning.push(r);
      if (json?.usage) {
        usage = {
          promptTokens: json.usage.prompt_tokens ?? undefined,
          completionTokens: json.usage.completion_tokens ?? undefined,
        };
      }
    } catch {
      /* partial or non-JSON line */
    }
  }

  return { tokens, reasoning, rest, done, usage, error };
}

/** Rough token estimate (~4 characters per token) for when the API sends no usage. */
export const estimateTokens = (text: string) => Math.max(1, Math.round(text.length / 4));
