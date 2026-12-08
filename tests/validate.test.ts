import { describe, expect, it } from "vitest";
import { LIMITS, looksLikeNvidiaKey, validateChatRequest } from "@/lib/validate";

const user = (content = "hi") => ({ role: "user", content });

describe("validateChatRequest", () => {
  it("accepts a normal request with defaults", () => {
    const r = validateChatRequest({ messages: [{ role: "system", content: "s" }, user()] });
    expect(r.ok && r.value).toEqual({ messages: [{ role: "system", content: "s" }, { role: "user", content: "hi" }], tier: "auto", thinking: false, temperature: undefined });
  });

  it.each([
    [null, /JSON object/],
    [{ messages: [] }, /non-empty/],
    [{ messages: [{ role: "tool", content: "x" }] }, /invalid role/],
    [{ messages: [{ role: "user", content: 5 }] }, /must be a string/],
    [{ messages: [user(), { role: "system", content: "late" }] }, /first message/],
    [{ messages: [{ role: "assistant", content: "x" }] }, /user message/],
    [{ messages: [user()], tier: "ultra" }, /tier/],
    [{ messages: [user()], temperature: 9 }, /temperature/],
    [{ messages: Array.from({ length: LIMITS.maxMessages + 1 }, () => user()) }, /Too many/],
    [{ messages: [user("x".repeat(LIMITS.maxMessageChars + 1))] }, /too long/],
  ])("rejects %j", (body, msg) => {
    const r = validateChatRequest(body);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });

  it("rejects conversations over the total size limit", () => {
    const big = "x".repeat(LIMITS.maxMessageChars - 10);
    const r = validateChatRequest({ messages: [user(big), user(big)] });
    expect(r.ok).toBe(false);
  });

  it("only treats thinking: true as true", () => {
    const r = validateChatRequest({ messages: [user()], thinking: "yes" });
    expect(r.ok && r.value.thinking).toBe(false);
  });
});

describe("looksLikeNvidiaKey", () => {
  it("checks the nvapi- prefix and length", () => {
    expect(looksLikeNvidiaKey("nvapi-" + "a".repeat(40))).toBe(true);
    expect(looksLikeNvidiaKey("sk-" + "a".repeat(40))).toBe(false);
    expect(looksLikeNvidiaKey("nvapi-short")).toBe(false);
  });
});
