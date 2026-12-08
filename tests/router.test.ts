import { afterEach, describe, expect, it, vi } from "vitest";
import { extractErrorMessage, isModelGone, orderCandidates, routeChat, tierScore } from "@/lib/router";

const KEY = "nvapi-" + "t".repeat(40);
const sse = () => new Response("data: [DONE]\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("helpers", () => {
  it("puts the cached working model first", () => {
    expect(orderCandidates(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(orderCandidates(["a", "b"])).toEqual(["a", "b"]);
  });
  it("reads error messages from several upstream shapes", () => {
    expect(extractErrorMessage(JSON.stringify({ error: { message: "m1" } }), 400)).toBe("m1");
    expect(extractErrorMessage(JSON.stringify({ detail: "m2" }), 400)).toBe("m2");
    expect(extractErrorMessage("", 503)).toBe("Upstream API returned HTTP 503");
  });
  it("detects retired models", () => {
    expect(isModelGone(404, "")).toBe(true);
    expect(isModelGone(400, "Model has reached end of life")).toBe(true);
    expect(isModelGone(400, "bad temperature")).toBe(false);
  });
  it("scores small models higher for light", () => {
    expect(tierScore("meta/llama-3.1-8b-instruct", "light")).toBeGreaterThan(tierScore("nvidia/llama-3.1-nemotron-ultra-253b", "light"));
    expect(tierScore("nvidia/llama-3.1-nemotron-ultra-253b", "heavy")).toBeGreaterThan(tierScore("meta/llama-3.1-8b-instruct", "heavy"));
  });
});

describe("routeChat", () => {
  it("skips a retired model and a rate-limited one, then succeeds", async () => {
    vi.stubEnv("KORE_MEDIUM_MODELS", "gone/model,busy/model,good/model");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model;
      calls.push(model);
      if (model === "gone/model") return new Response(JSON.stringify({ error: { message: "end of life" } }), { status: 410 });
      if (model === "busy/model") return new Response("slow down", { status: 429 });
      return sse();
    }));
    const r = await routeChat([{ role: "user", content: "hi" }], { tier: "medium", apiKey: KEY });
    expect(r.model).toBe("good/model");
    expect(calls).toEqual(["gone/model", "busy/model", "good/model"]);
  });

  it("disables thinking on the light tier even when requested", async () => {
    vi.stubEnv("KORE_LIGHT_MODELS", "fast/model");
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return sse();
    }));
    await routeChat([{ role: "user", content: "hi" }], { tier: "light", apiKey: KEY + "x", thinking: true });
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("stops immediately on a rejected key", async () => {
    vi.stubEnv("KORE_HEAVY_MODELS", "a/model,b/model");
    const f = vi.fn(async () => new Response("unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", f);
    await expect(routeChat([{ role: "user", content: "hi" }], { tier: "heavy", apiKey: KEY + "y" })).rejects.toMatchObject({ status: 401, code: "bad_key" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports an upstream rate limit when every model is busy", async () => {
    vi.stubEnv("KORE_LIGHT_MODELS", "a/model");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/models") ? new Response(JSON.stringify({ data: [] })) : new Response("busy", { status: 429 }))));
    await expect(routeChat([{ role: "user", content: "hi" }], { tier: "light", apiKey: KEY + "z" })).rejects.toMatchObject({ status: 429, code: "upstream_rate_limited" });
  });
});
