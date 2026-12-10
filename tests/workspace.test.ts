import { describe, expect, it } from "vitest";
import { artifactsOf, artifactTitle, codeBlocks, isArtifact, previewDocument } from "@/lib/artifacts";
import { toApiMessages } from "@/lib/client";
import { decodeShare, encodeShare } from "@/lib/share";
import { migrateV3, normalise } from "@/lib/storage";
import { addMessage, branch, newChat, newestLeaf, removeSubtree, siblings, switchSibling, titleFrom } from "@/lib/tree";
import type { Chat, Message } from "@/lib/types";
import { validateChatRequest } from "@/lib/validate";

let clock = 1;
const msg = (id: string, parentId: string | null, role: Message["role"], content = id): Message => ({ id, parentId, role, content, createdAt: clock++ });

function sample(): Chat {
  let c = newChat();
  c = addMessage(c, msg("u1", null, "user"));
  c = addMessage(c, msg("a1", "u1", "assistant"));
  c = addMessage(c, msg("u2", "a1", "user"));
  c = addMessage(c, msg("a2", "u2", "assistant"));
  c = addMessage(c, msg("a2b", "u2", "assistant")); // regenerated
  c = addMessage(c, msg("u2e", "a1", "user")); // edited u2
  c = addMessage(c, msg("a3", "u2e", "assistant"));
  return c;
}

describe("conversation tree", () => {
  it("shows the branch ending at the leaf", () => {
    expect(branch(sample()).map((m) => m.id)).toEqual(["u1", "a1", "u2e", "a3"]);
  });

  it("lists siblings in order", () => {
    const c = sample();
    expect(siblings(c, "u2e")).toMatchObject({ index: 1 });
    expect(siblings(c, "u2e").list.map((m) => m.id)).toEqual(["u2", "u2e"]);
  });

  it("switching to an older edit shows that edit's newest reply", () => {
    const c = switchSibling(sample(), "u2e", -1);
    expect(branch(c).map((m) => m.id)).toEqual(["u1", "a1", "u2", "a2b"]);
    expect(branch(switchSibling(c, "a2b", -1)).map((m) => m.id)).toEqual(["u1", "a1", "u2", "a2"]);
  });

  it("finds the newest leaf", () => {
    expect(newestLeaf(sample(), "u1")).toBe("a3");
  });

  it("removes a subtree and falls back to the parent", () => {
    const c = removeSubtree(sample(), "u2e");
    expect(Object.keys(c.messages)).not.toContain("a3");
    expect(c.leafId).toBe("a1");
  });

  it("makes short titles", () => {
    expect(titleFrom("hi")).toBe("hi");
    expect(titleFrom("```js\ncode\n``` explain this please")).toBe("explain this please");
    expect(titleFrom("a ".repeat(60)).length).toBeLessThanOrEqual(48);
  });
});

describe("storage", () => {
  it("migrates a 0.4 workspace into a tree", () => {
    const v3 = {
      version: 3,
      chats: [{ id: "c1", title: "Old", model: "heavy", messages: [{ id: "m1", role: "user", content: "hi", createdAt: 1 }, { id: "m2", role: "assistant", content: "hello", createdAt: 2, meta: { model: "x/y", tier: "light" } }], createdAt: 1, updatedAt: 2 }],
      memories: [{ id: "x", text: "Prefers Rust", createdAt: 1 }],
      projects: [{ id: "p1", name: "Thesis", description: "", instructions: "Be formal", color: "#fff", createdAt: 1 }],
      settings: { apiKey: "nvapi-abcdefghijklmnopqrstuvwxyz", displayName: "far", sendWith: "ctrl-enter" },
    };
    const w = migrateV3(v3);
    expect(w.version).toBe(4);
    expect(branch(w.chats[0]).map((m) => m.content)).toEqual(["hi", "hello"]);
    expect(w.chats[0].model).toBe("auto");
    expect(w.settings.keys.nvidia).toBe("nvapi-abcdefghijklmnopqrstuvwxyz");
    expect(w.settings.instructions).toContain("My name is far.");
    expect(w.settings.instructions).toContain("- Prefers Rust");
    expect(w.settings.sendWith).toBe("ctrl-enter");
    expect(w.projects[0]).toMatchObject({ name: "Thesis", instructions: "Be formal", files: [] });
  });

  it("normalises junk without throwing and repairs dangling parents", () => {
    expect(normalise(null).chats).toEqual([]);
    const w = normalise({ version: 4, chats: [{ id: "c", messages: { a: { id: "a", parentId: "gone", role: "user", content: "x" } }, leafId: "a" }, { nope: 1 }], settings: { theme: "neon", keys: { nvidia: "k", evil: "x" } } });
    expect(w.chats).toHaveLength(1);
    expect(w.chats[0].messages.a.parentId).toBeNull();
    expect(w.settings.theme).toBe("dark");
    expect(w.settings.keys).toEqual({ nvidia: "k" });
  });
});

describe("share links", () => {
  it("round-trip a chat through the URL fragment", async () => {
    const chat = { v: 1 as const, title: "Ünïcode ✓", messages: [{ role: "user" as const, content: "x".repeat(5000) }, { role: "assistant" as const, content: "ok", model: "Kimi" }] };
    const frag = await encodeShare(chat);
    expect(frag).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(frag.length).toBeLessThan(400);
    expect(await decodeShare(`#${frag}`)).toEqual(chat);
  });

  it("returns null for a broken link", async () => {
    expect(await decodeShare("#not-a-real-link")).toBeNull();
  });
});

describe("artifacts", () => {
  const long = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");

  it("decides what becomes an artifact", () => {
    expect(isArtifact("html", "<p>hi</p>")).toBe(true);
    expect(isArtifact("mermaid", "graph TD; A-->B")).toBe(true);
    expect(isArtifact("python", "print(1)")).toBe(false);
    expect(isArtifact("python", long)).toBe(true);
  });

  it("takes the file name from a first-line comment", () => {
    expect(artifactTitle("python", "# check_ipv6.py\nimport socket")).toBe("check_ipv6.py");
    expect(artifactTitle("ts", "// src/lib/app.ts\nexport {}")).toBe("app.ts");
    expect(artifactTitle("html", "<!-- index.html -->\n<p>")).toBe("index.html");
    expect(artifactTitle("rust", "fn main() {}")).toBe("snippet.rs");
    expect(artifactTitle("svg", "<svg/>")).toBe("image.svg");
  });

  it("finds fenced blocks, including one still being streamed", () => {
    const md = "Intro\n\n```python\nprint(1)\n```\n\nThen\n\n~~~html\n<b>x</b>\n~~~\n\n```js\nconst a = 1;";
    expect(codeBlocks(md)).toEqual([
      { lang: "python", code: "print(1)" },
      { lang: "html", code: "<b>x</b>" },
      { lang: "js", code: "const a = 1;" },
    ]);
    expect(artifactsOf(md).map((a) => a.title)).toEqual(["page.html"]);
  });

  it("builds preview documents", () => {
    expect(previewDocument({ lang: "svg", code: "<svg></svg>" }, true)).toContain("<svg></svg>");
    expect(previewDocument({ lang: "mermaid", code: "graph TD; A-->B</pre><script>" }, false)).toContain("A-->B&lt;/pre>&lt;script>");
    expect(previewDocument({ lang: "html", code: "<html><body>x</body></html>" }, true)).toBe("<html><body>x</body></html>");
  });
});

describe("API messages", () => {
  it("inlines text files, keeps images, skips failed replies and merges repeats", () => {
    const out = toApiMessages([
      { ...msg("u1", null, "user", "look"), attachments: [{ id: "f", kind: "text", name: "a.txt", size: 3, data: "abc" }, { id: "i", kind: "image", name: "p.png", size: 10, data: "data:image/png;base64,AAAA" }] },
      { ...msg("a1", "u1", "assistant", ""), error: "boom" },
      msg("u2", "a1", "user", "again"),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].content).toContain('<file name="a.txt">\nabc\n</file>');
    expect(out[0].content).toContain("again");
    expect(out[0].images).toEqual(["data:image/png;base64,AAAA"]);
  });

  it("drops the oldest images once over budget", () => {
    const big = "data:image/jpeg;base64," + "A".repeat(2_000_000);
    const out = toApiMessages([
      { ...msg("u1", null, "user", "one"), attachments: [{ id: "1", kind: "image", name: "1", size: 1, data: big }] },
      msg("a1", "u1", "assistant", "ok"),
      { ...msg("u2", "a1", "user", "two"), attachments: [{ id: "2", kind: "image", name: "2", size: 1, data: big }] },
    ]);
    expect(out[0].images).toBeUndefined();
    expect(out[0].content).toContain("not resent");
    expect(out[2].images).toHaveLength(1);
  });
});

describe("validateChatRequest", () => {
  const ok = { model: "auto", messages: [{ role: "user", content: "hi" }] };

  it("accepts a normal request", () => {
    expect(validateChatRequest(ok)).toMatchObject({ ok: true, value: { model: "auto", thinking: false, search: null, system: "" } });
  });

  it.each([
    [{ ...ok, model: "evil:thing" }, "Unknown model"],
    [{ ...ok, messages: [] }, "non-empty"],
    [{ ...ok, messages: [{ role: "system", content: "x" }] }, "invalid role"],
    [{ ...ok, messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "yo" }] }, "last message"],
    [{ ...ok, messages: [{ role: "user", content: "x", images: ["https://evil/x.png"] }] }, "Images"],
    [{ ...ok, messages: [{ role: "assistant", content: "x", images: ["data:image/png;base64,AA"] }, { role: "user", content: "y" }] }, "invalid images"],
  ])("rejects bad input %#", (body, msgPart) => {
    const r = validateChatRequest(body);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain(msgPart);
  });

  it("accepts data-URL images and a search provider", () => {
    const r = validateChatRequest({ ...ok, search: "brave", messages: [{ role: "user", content: "what is this", images: ["data:image/jpeg;base64,/9j/AA=="] }] });
    expect(r).toMatchObject({ ok: true, value: { search: "brave" } });
  });
});
