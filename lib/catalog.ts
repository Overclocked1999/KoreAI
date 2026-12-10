/**
 * Model catalog: what KoreAI knows about the models it can offer.
 *
 * The NVIDIA list is not hard-coded as "what exists". The server asks
 * NVIDIA's /v1/models for the live list and only shows models that are
 * actually there. The table below adds names and tags for the models we
 * know; anything else NVIDIA lists that looks like a chat model is still
 * shown, with tags guessed from its id.
 */

export type ProviderId = "nvidia" | "openai" | "openrouter" | "groq" | "anthropic";
export type Tag = "fast" | "reasoning" | "vision" | "code" | "long context" | "general" | "preview";
export type Tier = "light" | "medium" | "heavy";
export type Health = "ok" | "slow" | "down" | "unknown";

export type ModelInfo = {
  /** `provider:model-id`, the id the client sends back. */
  key: string;
  provider: ProviderId;
  id: string;
  name: string;
  maker: string;
  tags: Tag[];
  context?: string;
  vision: boolean;
  /** Accepts NVIDIA's `chat_template_kwargs.enable_thinking` switch. */
  thinkingSwitch?: boolean;
  curated: boolean;
  health?: Health;
  /** Measured on the server: time to first token and output tokens per second. */
  speed?: { ttftMs?: number; tps?: number };
};

type Known = Omit<ModelInfo, "key" | "provider" | "id" | "curated" | "health" | "speed" | "vision"> & { vision?: boolean };

/** Models we have names and tags for, in the order the picker shows them. */
export const KNOWN_NVIDIA: Record<string, Known> = {
  "moonshotai/kimi-k3.1-pro": { name: "Kimi K3.1 Pro", maker: "Moonshot AI", tags: ["reasoning", "vision", "long context"], context: "1M", vision: true },
  "nvidia/nemotron-3-ultra-550b-a55b": { name: "Nemotron 3 Ultra", maker: "NVIDIA", tags: ["reasoning"], thinkingSwitch: true },
  "mistralai/mistral-large-4-1t-a52b": { name: "Mistral Large 4", maker: "Mistral AI", tags: ["general", "code"] },
  "z-ai/glm-5.3-flash": { name: "GLM-5.3 Flash", maker: "Z.ai", tags: ["fast", "code"] },
  "minimaxai/minimax-m3.1-flash": { name: "MiniMax M3.1 Flash", maker: "MiniMax", tags: ["fast", "general"] },
  "stepfun-ai/step-5-preview": { name: "Step 5 Preview", maker: "StepFun", tags: ["reasoning", "preview"] },
  "thinkingmachines/inkling-2-small": { name: "Inkling 2 Small", maker: "Thinking Machines", tags: ["general"] },
  "thinkingmachines/inkling-2-mini": { name: "Inkling 2 Mini", maker: "Thinking Machines", tags: ["fast"] },
  "nvidia/nemotron-3.5-super-vl-120b-a12b": { name: "Nemotron 3.5 Super VL", maker: "NVIDIA", tags: ["vision", "general"], vision: true, thinkingSwitch: true },
  "nvidia/nemotron-3.5-lightning-30b-a3b": { name: "Nemotron 3.5 Lightning", maker: "NVIDIA", tags: ["fast"], thinkingSwitch: true },
  "nvidia/nemotron-3.5-bolt-e4b": { name: "Nemotron 3.5 Bolt", maker: "NVIDIA", tags: ["fast"], thinkingSwitch: true },
  "poolside/laguna-xs-2.1": { name: "Laguna XS 2.1", maker: "Poolside", tags: ["fast", "code"] },
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning": { name: "Nemotron 3 Nano Omni", maker: "NVIDIA", tags: ["reasoning", "vision", "fast"], vision: true, thinkingSwitch: true },
  "google/gemma-3-12b-it": { name: "Gemma 3 12B", maker: "Google", tags: ["vision", "fast"], vision: true },
  "google/gemma-3-4b-it": { name: "Gemma 3 4B", maker: "Google", tags: ["vision", "fast"], vision: true },
};

/**
 * Auto mode's starting order per tier, best first. Measured speed overrides
 * it: anything slow sinks below anything fast (see autoCandidates). The
 * order reflects measurements on NVIDIA's free endpoints in December 2026.
 */
export const AUTO_PREFERENCE: Record<Tier | "vision", string[]> = {
  light: ["thinkingmachines/inkling-2-mini", "nvidia/nemotron-3.5-bolt-e4b", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia/nemotron-3.5-lightning-30b-a3b", "z-ai/glm-5.3-flash"],
  medium: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "z-ai/glm-5.3-flash", "mistralai/mistral-large-4-1t-a52b", "minimaxai/minimax-m3.1-flash", "thinkingmachines/inkling-2-small"],
  heavy: ["moonshotai/kimi-k3.1-pro", "nvidia/nemotron-3-ultra-550b-a55b", "stepfun-ai/step-5-preview", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "mistralai/mistral-large-4-1t-a52b"],
  vision: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "moonshotai/kimi-k3.1-pro", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "google/gemma-3-12b-it", "google/gemma-3-4b-it"],
};

/** Ids that are not chat models (embeddings, safety, speech, images, biology…). */
export const NOT_CHAT =
  /embed|rerank|guard|safety|reward|retriev|clip|parse|ocr|riva|parakeet|canary|whisper|tts|flux|stable-diffusion|sdxl|cosmos|bge|arctic|neva|vila|paligemma|fuyu|kosmos|deplot|synthetic|topic-control|nemoretriever|molmim|esm|alphafold|diffdock|genmol|proteinmpnn|rfdiffusion|evo2|maxine|studiovoice|usdcode|usdsearch|dall-e|gpt-image|sora|moderation|transcribe|audio|realtime|search-preview|davinci|babbage|gliner|pii|ising|calibration|decider|classif|nemoguard|llamaguard|shieldgemma/i;

const titleCase = (s: string) =>
  s
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => (/^\d/.test(w) || w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");

/** Guess tags for a model we have no entry for. */
export function guessTags(id: string): Tag[] {
  const s = id.toLowerCase();
  const tags = new Set<Tag>();
  if (/flash|mini|nano|small|lite|haiku|lightning|bolt|instant|\b[1-9]b\b|-[1-9]b|xs/.test(s)) tags.add("fast");
  if (/reason|think|r1\b|-r1|o[134]\b|o[134]-|ultra|opus|pro\b|-pro|qwq|k3|k2/.test(s)) tags.add("reasoning");
  if (/vl\b|-vl|vision|gemma-3|llama-4|gpt-4o|gpt-4\.1|gpt-5|claude|pixtral|-omni/.test(s)) tags.add("vision");
  if (/code|coder|codestral|devstral|laguna/.test(s)) tags.add("code");
  if (/preview|beta|exp/.test(s)) tags.add("preview");
  if (!tags.size) tags.add("general");
  return [...tags];
}

export function describeModel(provider: ProviderId, id: string, displayName?: string, vision?: boolean): ModelInfo {
  const known = provider === "nvidia" ? KNOWN_NVIDIA[id] : undefined;
  if (known) {
    return { key: `${provider}:${id}`, provider, id, curated: true, ...known, vision: known.vision ?? known.tags.includes("vision") };
  }
  const [maker, rest] = id.includes("/") ? [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)] : [PROVIDER_NAMES[provider], id];
  const tags = guessTags(id);
  if (vision === true && !tags.includes("vision")) tags.push("vision");
  if (vision === false && tags.includes("vision")) tags.splice(tags.indexOf("vision"), 1);
  if (!tags.length) tags.push("general");
  return {
    key: `${provider}:${id}`,
    provider,
    id,
    name: displayName || titleCase(rest.replace(/[:@].*$/, "")),
    maker: provider === "nvidia" || provider === "openrouter" ? titleCase(maker) : PROVIDER_NAMES[provider],
    tags,
    vision: tags.includes("vision"),
    curated: false,
  };
}

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  nvidia: "NVIDIA",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  groq: "Groq",
  anthropic: "Anthropic",
};

/** Turn a provider's raw /models list into picker entries: chat models only, known ones first. */
export type RawModel = { id: string; name?: string; vision?: boolean };

export function buildCatalog(provider: ProviderId, raw: RawModel[]): ModelInfo[] {
  const seen = new Set<string>();
  const list: ModelInfo[] = [];
  for (const m of raw) {
    if (!m.id || seen.has(m.id) || NOT_CHAT.test(m.id)) continue;
    if (provider === "openai" && !/^(gpt|o\d|chatgpt)/i.test(m.id)) continue;
    seen.add(m.id);
    list.push(describeModel(provider, m.id, m.name, m.vision));
  }
  const order = Object.keys(KNOWN_NVIDIA);
  return list.sort((a, b) => {
    if (a.curated !== b.curated) return a.curated ? -1 : 1;
    if (a.curated) return order.indexOf(a.id) - order.indexOf(b.id);
    return a.name.localeCompare(b.name);
  });
}

/** Split `provider:model/id` into its parts. Returns null for anything malformed. */
export function parseModelKey(key: string): { provider: ProviderId; id: string } | null {
  const i = key.indexOf(":");
  if (i <= 0) return null;
  const provider = key.slice(0, i) as ProviderId;
  const id = key.slice(i + 1);
  if (!(provider in PROVIDER_NAMES) || !id || id.length > 200 || /\s/.test(id)) return null;
  return { provider, id };
}

/**
 * Auto mode: candidates for a tier, best first.
 *
 * 1. Models marked down are skipped.
 * 2. The tier's preferred models come first, then any other model that fits.
 * 3. Measured speed decides over the list: every model that is slow (low
 *    tokens per second, a long wait for the first token, or a recent
 *    timeout) goes behind every model that is not. For Light, where speed
 *    is the whole point, fast models are also sorted by measured speed.
 */
export function autoCandidates(tier: Tier, available: ModelInfo[], needsVision: boolean, limit = 3): string[] {
  const usable = available.filter((m) => m.provider === "nvidia" && m.health !== "down" && (!needsVision || m.vision));
  const byId = new Map(usable.map((m) => [m.id, m]));
  const prefs = needsVision ? AUTO_PREFERENCE.vision : AUTO_PREFERENCE[tier];
  const ordered = [
    ...prefs.filter((id) => byId.has(id)),
    ...usable
      .filter((m) => !prefs.includes(m.id))
      .sort((a, b) => score(b, tier) - score(a, tier))
      .map((m) => m.id),
  ];
  const isSlow = (id: string) => byId.get(id)!.health === "slow";
  const fast = ordered.filter((id) => !isSlow(id));
  if (tier === "light") {
    const tps = (id: string) => byId.get(id)!.speed?.tps;
    // Measured models by speed; unmeasured ones keep their place after them.
    fast.sort((a, b) => {
      const ta = tps(a);
      const tb = tps(b);
      if (ta !== undefined && tb !== undefined) return tb - ta;
      if (ta !== undefined) return -1;
      if (tb !== undefined) return 1;
      return 0;
    });
  }
  const slow = ordered.filter(isSlow).sort((a, b) => (byId.get(b)!.speed?.tps ?? 0) - (byId.get(a)!.speed?.tps ?? 0));
  return [...fast, ...slow].slice(0, limit);
}

function score(m: ModelInfo, tier: Tier): number {
  const t = new Set(m.tags);
  let s = m.curated ? 10 : 0;
  if (tier === "light") s += t.has("fast") ? 20 : 0;
  if (tier === "medium") s += (t.has("code") ? 10 : 0) + (t.has("general") ? 8 : 0) + (t.has("fast") ? 5 : 0);
  if (tier === "heavy") s += t.has("reasoning") ? 20 : 0;
  if (t.has("preview")) s -= 5;
  return s;
}
