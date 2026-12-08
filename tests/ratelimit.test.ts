import { describe, expect, it } from "vitest";
import { clientIp, RateLimiter } from "@/lib/ratelimit";

describe("RateLimiter", () => {
  it("allows up to the limit, then blocks until the window slides", () => {
    const rl = new RateLimiter(3, 1000);
    expect(rl.check("ip", 0).ok).toBe(true);
    expect(rl.check("ip", 100).ok).toBe(true);
    const third = rl.check("ip", 200);
    expect(third.ok).toBe(true);
    expect(third.remaining).toBe(0);
    const blocked = rl.check("ip", 300);
    expect(blocked.ok).toBe(false);
    expect(blocked.resetMs).toBe(700);
    expect(rl.check("ip", 1001).ok).toBe(true);
  });

  it("tracks keys independently", () => {
    const rl = new RateLimiter(1, 1000);
    expect(rl.check("a", 0).ok).toBe(true);
    expect(rl.check("b", 0).ok).toBe(true);
    expect(rl.check("a", 1).ok).toBe(false);
  });
});

describe("clientIp", () => {
  it("prefers Netlify's header, then the first forwarded address", () => {
    expect(clientIp(new Headers({ "x-nf-client-connection-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientIp(new Headers({ "x-forwarded-for": "3.3.3.3, 10.0.0.1" }))).toBe("3.3.3.3");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
