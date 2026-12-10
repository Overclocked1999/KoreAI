import { describe, expect, it } from "vitest";
import { encodeEvent, fromAnthropic, fromOpenAI, parseEvents, SSEParser, ThinkSplitter, type StreamEvent } from "@/lib/stream";

const sse = (objs: unknown[]) => objs.map((o) => `data: ${JSON.stringify(o)}\n\n`).join("") + "data: [DONE]\n\n";
const delta = (d: Record<string, unknown>) => ({ choices: [{ delta: d }] });

function runOpenAI(text: string, chunk = 7): StreamEvent[] {
  const p = new SSEParser();
  const think = new ThinkSplitter();
  const out: StreamEvent[] = [];
  for (let i = 0; i < text.length; i += chunk) for (const raw of p.push(text.slice(i, i + chunk))) out.push(...fromOpenAI(raw, think));
  for (const raw of p.flush()) out.push(...fromOpenAI(raw, think));
  out.push(...think.flush());
  return out;
}
const join = (ev: StreamEvent[], t: "text" | "reasoning") => ev.filter((e) => e.t === t).map((e) => (e as { v: string }).v).join("");

describe("OpenAI-style streams", () => {
  it("collects answer and reasoning tokens across odd chunk boundaries", () => {
    const ev = runOpenAI(sse([delta({ reasoning_content: "Let me " }), delta({ reasoning_content: "think." }), delta({ content: "Hello" }), delta({ content: ", world" })]), 5);
    expect(join(ev, "reasoning")).toBe("Let me think.");
    expect(join(ev, "text")).toBe("Hello, world");
  });

  it("moves a leading <think> block to reasoning even when tags are split", () => {
    const ev = runOpenAI(sse([delta({ content: "\n<thi" }), delta({ content: "nk>plan it</th" }), delta({ content: "ink>\n\nAnswer" })]), 3);
    expect(join(ev, "reasoning")).toBe("plan it");
    expect(join(ev, "text")).toBe("Answer");
  });

  it("leaves <think> alone when it is not at the start", () => {
    const ev = runOpenAI(sse([delta({ content: "Use the <think> tag like this." })]));
    expect(join(ev, "text")).toBe("Use the <think> tag like this.");
    expect(join(ev, "reasoning")).toBe("");
  });

  it("does not swallow a short answer that starts like a tag", () => {
    const ev = runOpenAI(sse([delta({ content: "<" })]));
    expect(join(ev, "text")).toBe("<");
  });

  it("reports upstream errors and usage", () => {
    const ev = runOpenAI(sse([{ error: { message: "overloaded" } }, { choices: [], usage: { prompt_tokens: 5, completion_tokens: 9 } }]));
    expect(ev).toContainEqual({ t: "error", v: "overloaded" });
    expect(ev).toContainEqual({ t: "usage", in: 5, out: 9 });
  });
});

describe("Anthropic streams", () => {
  it("maps text and thinking deltas", () => {
    const p = new SSEParser();
    const text =
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12}}}\n\n' +
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}\n\n' +
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n\n' +
      'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":3}}\n\n' +
      'event: error\ndata: {"type":"error","error":{"message":"Overloaded"}}\n\n';
    const ev = p.push(text).flatMap(fromAnthropic);
    expect(ev).toEqual([
      { t: "usage", in: 12 },
      { t: "reasoning", v: "hmm" },
      { t: "text", v: "Hi" },
      { t: "usage", out: 3 },
      { t: "error", v: "Overloaded" },
    ]);
  });
});

describe("KoreAI's own events", () => {
  it("round-trip through encode and parse", () => {
    const events: StreamEvent[] = [{ t: "meta", model: "M", provider: "NVIDIA", tier: "light" }, { t: "text", v: "a\nb" }, { t: "done" }];
    const wire = events.map(encodeEvent).join("");
    const p = new SSEParser();
    const got = [...parseEvents(p, wire.slice(0, 20)), ...parseEvents(p, wire.slice(20))];
    expect(got).toEqual(events);
  });
});
