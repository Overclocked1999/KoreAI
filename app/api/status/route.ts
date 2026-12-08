/** GET /api/status: what the server can offer, without exposing secrets. */

import { getModelTiers, serverApiKey } from "@/lib/router";
import { serverKeyLimiter } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const limiter = serverKeyLimiter();
  return Response.json(
    {
      ok: true,
      version: process.env.npm_package_version ?? "0.4.0",
      serverKey: !!serverApiKey(),
      rateLimit: { limit: limiter.limit, windowSeconds: limiter.windowMs / 1000 },
      tiers: getModelTiers(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
