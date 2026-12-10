/**
 * GET /api/models?provider=nvidia
 *
 * The live model list for a provider, with health. NVIDIA works with the
 * server key; the other providers need the visitor's key in `x-kore-key`.
 * Also used by Settings to test a key.
 */

import { after } from "next/server";
import { PROVIDER_NAMES, type ProviderId } from "@/lib/catalog";
import { getModels, maybeProbe } from "@/lib/server/models";
import { ApiError, looksLikeKey, serverNvidiaKey } from "@/lib/server/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const provider = (new URL(req.url).searchParams.get("provider") ?? "nvidia") as ProviderId;
  if (!(provider in PROVIDER_NAMES)) return json({ error: "Unknown provider." }, 400);

  const clientKey = req.headers.get("x-kore-key")?.trim() || "";
  if (clientKey && !looksLikeKey(clientKey)) return json({ error: "That key doesn't look right.", code: "bad_key" }, 400);
  const serverKey = provider === "nvidia" ? serverNvidiaKey() : undefined;
  const key = clientKey || serverKey;
  if (!key) return json({ provider, models: [], live: false, serverKey: false, error: `Add your ${PROVIDER_NAMES[provider]} key to list its models.`, code: "no_key" });

  try {
    const { models, live } = await getModels(provider, key);
    if (!clientKey && serverKey) {
      const probe = maybeProbe(serverKey, models);
      if (probe) after(probe);
    }
    return json({ provider, models, live, serverKey: !!serverKey });
  } catch (err) {
    if (err instanceof ApiError) return json({ error: err.message, code: err.code }, err.status);
    return json({ error: `Couldn't reach ${PROVIDER_NAMES[provider]}.`, code: "upstream_error" }, 502);
  }
}
