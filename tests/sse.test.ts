import { describe, expect, it } from "vitest";
import { estimateTokens, parseSSE } from "@/lib/sse";

const ev = (obj: unknown) => `data: ${JSON.stringify(obj)}\n`;

describe("parseSSE", () => {
  it("extracts content and reasoning tokens", () => {
    const buf = ev({ choices: [{ delta: { reasoning_content: "think " } }] }) + ev({ choices: [{ delta: { content: "Hello" } }] }) + ev({ choices: [{ delta: { reasoning: "more" } }] });
    const r = parseSSE(buf);
    expect(r.tokens).toEqual(["Hello"]);
    expect(r.reasoning).toEqual(["think ", "more"]);
    expect(r.rest).toBe("");
  });

  it("keeps a partial trailing line for the next chunk", () => {
    const full = ev({ choices: [{ delta: { content: "A" } }] });
    const first = parseSSE(full.slice(0, 20));
    expect(first.tokens).toEqual([]);
    const second = parseSSE(first.rest + full.slice(20));
    expect(second.tokens).toEqual(["A"]);
  });

  it("handles CRLF, [DONE] and usage", () => {
    const buf = `data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }], usage: { completion_tokens: 42 } })}\r\ndata: [DONE]\r\n`;
    const r = parseSSE(buf);
    expect(r.tokens).toEqual(["x"]);
    expect(r.done).toBe(true);
    expect(r.usage?.completionTokens).toBe(42);
  });

  it("surfaces error payloads", () => {
    expect(parseSSE(ev({ error: { message: "quota" } })).error).toBe("quota");
    expect(parseSSE(ev({ error: "boom" })).error).toBe("boom");
  });

  it("ignores comments and junk", () => {
    expect(parseSSE(": keepalive\ndata: not json\n\n").tokens).toEqual([]);
  });
});

describe("estimateTokens", () => {
  it("is roughly chars/4 and never zero", () => {
    expect(estimateTokens("")).toBe(1);
    expect(estimateTokens("a".repeat(400))).toBe(100);
  });
});
