import { describe, expect, it } from "vitest";
import { buildChatRequest, looksLikeKey, PROVIDERS } from "@/lib/server/providers";
import { searchContext } from "@/lib/server/search";

const img = "data:image/png;base64,iVBORw0KGgo=";
const msgs = [{ role: "user" as const, content: "what is this", images: [img] }];

describe("buildChatRequest", () => {
  it("builds an NVIDIA request with image parts, a token cap and the thinking switch", () => {
    const { url, init } = buildChatRequest("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvapi-x", msgs, { system: "sys", thinking: true, thinkingSwitch: true });
    const body = JSON.parse(String(init.body));
    expect(url).toBe(`${PROVIDERS.nvidia.base}/chat/completions`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer nvapi-x");
    expect(body.messages[0]).toEqual({ role: "system", content: "sys" });
    expect(body.messages[1].content).toEqual([{ type: "text", text: "what is this" }, { type: "image_url", image_url: { url: img } }]);
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: true });
    expect(body.max_tokens).toBeGreaterThan(1000);
  });

  it("leaves the thinking switch off for models that don't take it", () => {
    const { init } = buildChatRequest("nvidia", "moonshotai/kimi-k3.1-pro", "k", [{ role: "user", content: "hi" }], { system: "", thinking: true });
    expect(JSON.parse(String(init.body)).chat_template_kwargs).toBeUndefined();
  });

  it("asks OpenAI-compatible providers for usage and sends no token cap", () => {
    const { url, init } = buildChatRequest("openai", "gpt-5.5", "sk-x", [{ role: "user", content: "hi" }], { system: "", thinking: false });
    const body = JSON.parse(String(init.body));
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(body.stream_options).toEqual({ include_usage: true });
    expect(body.max_tokens).toBeUndefined();
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
  });

  it("builds an Anthropic Messages request", () => {
    const { url, init } = buildChatRequest("anthropic", "claude-sonnet-5-5", "sk-ant-x", msgs, { system: "sys", thinking: true });
    const body = JSON.parse(String(init.body));
    const h = init.headers as Record<string, string>;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(h["x-api-key"]).toBe("sk-ant-x");
    expect(h["anthropic-version"]).toBeTruthy();
    expect(body.system).toBe("sys");
    expect(body.thinking).toEqual({ type: "enabled", budget_tokens: 6000 });
    expect(body.max_tokens).toBeGreaterThan(body.thinking.budget_tokens);
    expect(body.messages[0].content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
      { type: "text", text: "what is this" },
    ]);
  });

  it("never takes a base URL from the request", () => {
    for (const p of Object.values(PROVIDERS)) expect(p.base).toMatch(/^https:\/\//);
  });
});

describe("keys and search", () => {
  it("accepts real-looking keys and rejects junk", () => {
    expect(looksLikeKey("nvapi-abcdefghijklmnop1234")).toBe(true);
    expect(looksLikeKey("sk-ant-api03-abc_DEF-123456789")).toBe(true);
    expect(looksLikeKey("short")).toBe(false);
    expect(looksLikeKey("has spaces in it but is long")).toBe(false);
    expect(looksLikeKey("x\r\nInjected: header-value-1234")).toBe(false);
  });

  it("numbers search results for citations", () => {
    const ctx = searchContext([{ title: "A", url: "https://a.example", snippet: "alpha" }, { title: "B", url: "https://b.example", snippet: "beta" }], "2026-12-10");
    expect(ctx).toContain("[1] A\nhttps://a.example\nalpha");
    expect(ctx).toContain("[2] B");
    expect(searchContext([], "x")).toBe("");
  });
});
