// Finds which NVIDIA models work with your key and prints ready-to-paste tier lists.
//
// Usage:
//   npm run check-models                 asks NVIDIA for its model list and tests every chat model
//   npm run check-models -- a/b c/d      tests only the models you name
const chatUrl =
  process.env.NVIDIA_API_URL || process.env.QWEN_API_URL || "https://integrate.api.nvidia.com/v1/chat/completions";
const modelsUrl = chatUrl.replace(/\/chat\/completions\/?$/, "/models");
const key = process.env.NVIDIA_API_KEY || process.env.QWEN_API_KEY;

if (!key) {
  console.error("NVIDIA_API_KEY is not set. Put it in .env.local first.");
  process.exit(1);
}

const NOT_CHAT =
  /embed|rerank|guard|safety|reward|retriev|clip|parse|ocr|riva|parakeet|canary|whisper|tts|flux|stable-diffusion|sdxl|cosmos|bge|arctic|neva|vila|paligemma|fuyu|kosmos|deplot|synthetic|topic-control|content-safety|nemoretriever|molmim|esm|alphafold|diffdock|genmol|proteinmpnn|rfdiffusion|evo2|maxine|studiovoice|usdcode|usdsearch/i;

async function discover() {
  const res = await fetch(modelsUrl, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.data || []).map((m) => m.id).filter((id) => id && !NOT_CHAT.test(id));
}

async function test(model) {
  const started = Date.now();
  try {
    const res = await fetch(chatUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Say OK." }], max_tokens: 16 }),
      signal: AbortSignal.timeout(45_000),
    });
    const ms = Date.now() - started;
    if (res.ok) return { ok: true, ms };
    const text = (await res.text()).replace(/\s+/g, " ");
    if (res.status === 429) return { ok: false, note: "rate limited (try again in a minute)" };
    const short = /end of life/i.test(text) ? "retired" : /not found/i.test(text) ? "not enabled for your key" : text.slice(0, 90);
    return { ok: false, note: `HTTP ${res.status}: ${short}` };
  } catch (err) {
    return { ok: false, note: err.name === "TimeoutError" ? "timed out" : err.message };
  }
}

const named = process.argv.slice(2);
let models = named;
if (!models.length) {
  try {
    models = await discover();
    console.log(`NVIDIA lists ${models.length} chat-style models. Testing each (a minute or two)...\n`);
  } catch (err) {
    console.error(`Could not fetch the model list (${err.message}).`);
    console.error("Test specific models instead:  npm run check-models -- vendor/model-id");
    process.exit(1);
  }
}

const working = [];
let next = 0;
async function worker() {
  while (next < models.length) {
    const model = models[next++];
    const r = await test(model);
    if (r.ok) {
      working.push({ model, ms: r.ms });
      console.log(`OK      ${String(r.ms).padStart(5)} ms  ${model}`);
    } else if (named.length) {
      console.log(`FAILED            ${model}  (${r.note})`);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));

if (!working.length) {
  console.log("\nNo model worked. Your key may be limited, or NVIDIA may be rate limiting; wait a minute and retry.");
  process.exit(1);
}

// Fastest models go to Light; the rest are offered for Medium and Heavy in speed order.
working.sort((a, b) => a.ms - b.ms);
const ids = working.map((w) => w.model);
console.log(`\n${ids.length} model(s) work with your key. Suggested .env.local lines (edit to taste):\n`);
console.log(`KORE_LIGHT_MODELS=${ids.slice(0, 3).join(",")}`);
console.log(`KORE_MEDIUM_MODELS=${ids.slice(0, 4).join(",")}`);
console.log(`KORE_HEAVY_MODELS=${ids.slice(-4).reverse().join(",")}`);
