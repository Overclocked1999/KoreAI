import { describe, expect, it } from "vitest";
import { classifyPrompt, classifyText, resolveTier } from "@/lib/classify";

describe("classifyText", () => {
  it.each([
    ["hi", "light"],
    ["thanks!", "light"],
    ["12 * (4 + 3)", "light"],
    ["What is the capital of France?", "light"],
    ["Do you trust this source?", "light"],
    ["What's the latest news on fusion?", "light"],
    ["That seems reasonable to me", "light"],
  ])("routes %j to %s (no false keyword hits)", (text, tier) => {
    expect(classifyText(text).tier).toBe(tier);
  });

  it.each([
    ["Write a Rust function that parses a CSV line", "medium"],
    ["Why does my React component re-render twice?", "medium"],
    ["Fix this:\n```py\nprint(x\n```", "medium"],
    ["How do I call this API endpoint with curl?", "medium"],
  ])("routes code prompt %j to %s", (text, tier) => {
    expect(classifyText(text).tier).toBe(tier);
  });

  it.each([
    ["Design the architecture for a multi-region chat service", "heavy"],
    ["Do a security audit of this login flow", "heavy"],
    ["Explain step by step how to migrate from REST to gRPC", "heavy"],
  ])("routes deep task %j to %s", (text, tier) => {
    expect(classifyText(text).tier).toBe(tier);
  });

  it("sends very long prompts to heavy", () => {
    expect(classifyText("word ".repeat(1500)).tier).toBe("heavy");
  });
});

describe("classifyPrompt", () => {
  it("classifies only the latest user message, not the whole history", () => {
    const history = [
      { role: "user", content: "Design the architecture for a large codebase migration " + "x ".repeat(3000) },
      { role: "assistant", content: "…long answer…" },
      { role: "user", content: "thanks!" },
    ];
    expect(classifyPrompt(history).tier).toBe("light");
  });
});

describe("resolveTier", () => {
  it("honours a manual tier", () => {
    expect(resolveTier("HEAVY", [{ role: "user", content: "hi" }])).toEqual({ tier: "heavy", reason: "manual" });
  });
  it("falls back to auto for unknown values", () => {
    expect(resolveTier("bogus", [{ role: "user", content: "hi" }]).tier).toBe("light");
  });
});
