import { describe, expect, it } from "vitest";
import { emptyWorkspace, exportWorkspace, importWorkspace, normalise } from "@/lib/storage";
import { buildApiMessages } from "@/lib/client";

describe("workspace data", () => {
  it("migrates 0.3.x data (memory categories, project colours)", () => {
    const ws = normalise({
      chats: [{ id: "c1", title: "Old", messages: [{ id: "m", role: "user", content: "hi", createdAt: 1 }], updatedAt: 5, model: "light" }],
      memories: [{ id: "m1", text: "likes rust", category: "Preference", createdAt: 2 }],
      projects: [{ id: "p1", name: "Proj", description: "AI workspace", color: "steel" }],
      activeId: "missing",
    } as never);
    expect(ws.chats[0].createdAt).toBe(5);
    expect(ws.memories[0]).toEqual({ id: "m1", text: "likes rust", createdAt: 2 });
    expect(ws.projects[0].color.startsWith("#")).toBe(true);
    expect(ws.projects[0].instructions).toBe("");
    expect(ws.activeId).toBe("c1");
  });

  it("never exports the API key, and keeps the current key on import", () => {
    const ws = { ...emptyWorkspace(), settings: { ...emptyWorkspace().settings, apiKey: "nvapi-secret" } };
    const text = exportWorkspace(ws);
    expect(text).not.toContain("nvapi-secret");
    const back = importWorkspace(text, ws);
    expect(back.settings.apiKey).toBe("nvapi-secret");
  });

  it("rejects files that aren't backups", () => {
    expect(() => importWorkspace('{"hello":1}', emptyWorkspace())).toThrow(/not a KoreAI backup/);
  });
});

describe("buildApiMessages", () => {
  it("expands attachments and skips errors", () => {
    const out = buildApiMessages(
      "sys",
      [
        { id: "1", role: "user", content: "look", createdAt: 0, attachments: ["f1", "gone"] },
        { id: "2", role: "assistant", content: "oops", createdAt: 0, error: true },
      ],
      [{ id: "f1", name: "main.rs", size: 10, content: "fn main() {}", createdAt: 0 }],
    );
    expect(out).toHaveLength(2);
    expect(out[1].content).toContain("File: main.rs\n```rust\nfn main() {}\n```");
    expect(out[1].content).toContain("deleted from the workspace");
  });
});
