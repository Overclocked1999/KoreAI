import { describe, expect, it } from "vitest";
import { autoCandidates, buildCatalog, describeModel, guessTags, parseModelKey, type ModelInfo } from "@/lib/catalog";
import { HealthStore, isModelGone } from "@/lib/health";

const live = [
  "moonshotai/kimi-k3.1-pro",
  "nvidia/nemotron-3-ultra-550b-a55b",
  "z-ai/glm-5.3-flash",
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/nv-embedqa-e5-v5",
  "nvidia/llama-3.1-nemoguard-8b-content-safety",
  "acme/brand-new-chat-model-70b",
  "fastino/gliner2-pii",
  "perplexity/pplx-decider-v1.3",
].map((id) => ({ id }));

describe("buildCatalog", () => {
  const cat = buildCatalog("nvidia", live);

  it("drops embedding and safety models", () => {
    expect(cat.map((m) => m.id)).not.toContain("nvidia/nv-embedqa-e5-v5");
    expect(cat.map((m) => m.id)).not.toContain("nvidia/llama-3.1-nemoguard-8b-content-safety");
    expect(cat.map((m) => m.id)).not.toContain("fastino/gliner2-pii");
    expect(cat.map((m) => m.id)).not.toContain("perplexity/pplx-decider-v1.3");
  });

  it("lists known models first, in curated order, then unknown ones", () => {
    expect(cat[0].id).toBe("moonshotai/kimi-k3.1-pro");
    expect(cat[cat.length - 1].id).toBe("acme/brand-new-chat-model-70b");
    expect(cat[cat.length - 1].curated).toBe(false);
  });

  it("only shows models that are actually listed", () => {
    expect(cat.map((m) => m.id)).not.toContain("openai/gpt-oss-20b");
  });

  it("keeps only chat models from OpenAI", () => {
    const oa = buildCatalog("openai", [{ id: "gpt-5.5" }, { id: "text-embedding-3-large" }, { id: "dall-e-3" }, { id: "whisper-1" }, { id: "o4-mini" }]);
    expect(oa.map((m) => m.id)).toEqual(["gpt-5.5", "o4-mini"]);
  });

  it("uses a provider's own vision flag", () => {
    const or = buildCatalog("openrouter", [{ id: "acme/seer", name: "Acme: Seer", vision: true }]);
    expect(or[0].vision).toBe(true);
    expect(or[0].tags).toContain("vision");
  });
});

describe("model keys", () => {
  it("parses provider:model ids with slashes and colons", () => {
    expect(parseModelKey("nvidia:z-ai/glm-5.3-flash")).toEqual({ provider: "nvidia", id: "z-ai/glm-5.3-flash" });
    expect(parseModelKey("openrouter:meta-llama/llama-4:free")).toEqual({ provider: "openrouter", id: "meta-llama/llama-4:free" });
  });
  it("rejects unknown providers and junk", () => {
    expect(parseModelKey("evil:model")).toBeNull();
    expect(parseModelKey("nvidia:")).toBeNull();
    expect(parseModelKey("auto")).toBeNull();
    expect(parseModelKey("nvidia:has space")).toBeNull();
  });
});

describe("guessTags", () => {
  it.each([
    ["some/model-flash", "fast"],
    ["deepseek-ai/deepseek-r1", "reasoning"],
    ["qwen/qwen3-coder-480b", "code"],
    ["meta/llama-4-maverick", "vision"],
  ])("%s → %s", (id, tag) => {
    expect(guessTags(id)).toContain(tag);
  });
});

describe("autoCandidates", () => {
  const models: ModelInfo[] = buildCatalog("nvidia", live).map((m) => ({ ...m, health: "ok" as const }));

  it("uses the tier's preferred models first", () => {
    expect(autoCandidates("heavy", models, false)[0]).toBe("moonshotai/kimi-k3.1-pro");
    expect(autoCandidates("light", models, false)[0]).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
  });

  it("skips models that are down and moves slow ones to the back", () => {
    const m = models.map((x) => (x.id === "moonshotai/kimi-k3.1-pro" ? { ...x, health: "down" as const } : x.id === "nvidia/nemotron-3-ultra-550b-a55b" ? { ...x, health: "slow" as const } : x));
    const c = autoCandidates("heavy", m, false);
    expect(c).not.toContain("moonshotai/kimi-k3.1-pro");
    // Enough healthy models exist, so the slow one doesn't make the top three.
    expect(c).not.toContain("nvidia/nemotron-3-ultra-550b-a55b");
  });

  it("picks only vision models when images are attached", () => {
    const c = autoCandidates("light", models, true);
    expect(c.length).toBeGreaterThan(0);
    for (const id of c) expect(describeModel("nvidia", id).vision).toBe(true);
  });

  it("still finds something when none of the curated models exist", () => {
    const only = buildCatalog("nvidia", [{ id: "acme/brand-new-chat-model-70b" }]);
    expect(autoCandidates("medium", only, false)).toEqual(["acme/brand-new-chat-model-70b"]);
  });
});

describe("autoCandidates with measured speed", () => {
  // Numbers measured on the live deployment, 10 Dec 2026.
  const measured: Record<string, { health: "ok" | "slow" | "down" | "unknown"; tps?: number; ttftMs?: number }> = {
    "moonshotai/kimi-k3.1-pro": { health: "slow", tps: 71.6, ttftMs: 16541 },
    "nvidia/nemotron-3-ultra-550b-a55b": { health: "slow", tps: 7.0 },
    "mistralai/mistral-large-4-1t-a52b": { health: "slow", tps: 3.8 },
    "z-ai/glm-5.3-flash": { health: "slow" },
    "minimaxai/minimax-m3.1-flash": { health: "slow" },
    "stepfun-ai/step-5-preview": { health: "ok", tps: 24.5 },
    "thinkingmachines/inkling-2-small": { health: "slow", tps: 5.8 },
    "thinkingmachines/inkling-2-mini": { health: "ok", tps: 329 },
    "nvidia/nemotron-3.5-super-vl-120b-a12b": { health: "ok", tps: 108 },
    "nvidia/nemotron-3.5-lightning-30b-a3b": { health: "slow", tps: 6.0 },
    "nvidia/nemotron-3.5-bolt-e4b": { health: "ok", tps: 90 },
    "poolside/laguna-xs-2.1": { health: "slow", tps: 13.6 },
    "google/gemma-3-12b-it": { health: "down" },
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning": { health: "ok", tps: 59.9 },
  };
  const models = buildCatalog("nvidia", Object.keys(measured).map((id) => ({ id }))).map((m) => ({
    ...m,
    health: measured[m.id].health,
    speed: { tps: measured[m.id].tps, ttftMs: measured[m.id].ttftMs },
  }));

  it("never puts a slow model first when a fast one exists", () => {
    for (const tier of ["light", "medium", "heavy"] as const) {
      const first = autoCandidates(tier, models, false)[0];
      expect(measured[first].health, `${tier} picked ${first}`).toBe("ok");
    }
    expect(measured[autoCandidates("light", models, true)[0]].health).toBe("ok");
  });

  it("sends light messages to the fastest model", () => {
    expect(autoCandidates("light", models, false)[0]).toBe("thinkingmachines/inkling-2-mini");
  });

  it("keeps quality order for heavy among fast models", () => {
    expect(autoCandidates("heavy", models, false)[0]).toBe("stepfun-ai/step-5-preview");
  });

  it("still answers when everything is slow, fastest slow model first", () => {
    const allSlow = models.map((m) => ({ ...m, health: m.health === "down" ? ("down" as const) : ("slow" as const) }));
    expect(autoCandidates("medium", allSlow, false)[0]).toBe("thinkingmachines/inkling-2-mini");
  });
});

describe("HealthStore", () => {
  it("marks a model down after two failures and up again after a success", () => {
    const h = new HealthStore();
    const t = 1_000_000;
    expect(h.status("m", t)).toBe("unknown");
    h.failure("m", {}, t);
    expect(h.status("m", t)).toBe("slow");
    h.failure("m", {}, t);
    expect(h.status("m", t)).toBe("down");
    h.success("m", 900, t + 1);
    expect(h.status("m", t + 1)).toBe("ok");
  });

  it("forgets a down mark after a while", () => {
    const h = new HealthStore();
    h.failure("m", { hard: true }, 0);
    expect(h.status("m", 1)).toBe("down");
    expect(h.status("m", 16 * 60 * 1000)).toBe("unknown");
  });

  it("flags slow first tokens and low output speed", () => {
    const h = new HealthStore();
    h.success("m", 12_000, 0);
    expect(h.status("m", 1)).toBe("slow");
    h.success("n", 300, 0, 4);
    expect(h.status("n", 1)).toBe("slow");
    expect(h.measured("n")).toEqual({ ttftMs: 300, tps: 4 });
  });

  it("smooths speed from real replies", () => {
    const h = new HealthStore();
    h.success("m", 300, 0, 100);
    h.speed("m", 10, 1);
    expect(h.measured("m").tps).toBeCloseTo(46);
  });

  it("recognises retired models", () => {
    expect(isModelGone(404, "")).toBe(true);
    expect(isModelGone(400, "Model has reached end of life")).toBe(true);
    expect(isModelGone(500, "Internal error")).toBe(false);
  });
});
