/**
 * Workspace shape checks and migration. Pure, so it can be unit tested;
 * the browser side (IndexedDB) is in db.ts.
 */

import { DEFAULT_SETTINGS, PROJECT_COLORS, type Attachment, type Chat, type Message, type Project, type Settings, type Workspace } from "./types";
import { uid } from "./tree";

export const LEGACY_KEY = "koreai.workspace.v3";

export function emptyWorkspace(): Workspace {
  return { version: 4, chats: [], projects: [], settings: { ...DEFAULT_SETTINGS, keys: {} }, activeId: null };
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback = Date.now()) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function attachment(raw: unknown): Attachment | null {
  const a = obj(raw);
  if ((a.kind !== "image" && a.kind !== "text") || typeof a.data !== "string") return null;
  return { id: str(a.id, uid()), kind: a.kind, name: str(a.name, "file"), size: num(a.size, a.data.length), data: a.data };
}

function message(raw: unknown): Message | null {
  const m = obj(raw);
  if ((m.role !== "user" && m.role !== "assistant") || typeof m.id !== "string") return null;
  return {
    id: m.id,
    parentId: typeof m.parentId === "string" ? m.parentId : null,
    role: m.role,
    content: str(m.content),
    createdAt: num(m.createdAt),
    reasoning: typeof m.reasoning === "string" && m.reasoning ? m.reasoning : undefined,
    attachments: arr(m.attachments).map(attachment).filter((x): x is Attachment => !!x),
    sources: arr<{ title?: unknown; url?: unknown }>(m.sources)
      .filter((s) => typeof s?.url === "string")
      .map((s) => ({ title: str(s.title, String(s.url)), url: String(s.url) })),
    model: typeof m.model === "string" ? m.model : undefined,
    meta: m.meta && typeof m.meta === "object" ? (m.meta as Message["meta"]) : undefined,
    error: typeof m.error === "string" ? m.error : undefined,
    stopped: m.stopped === true || undefined,
  };
}

function chat(raw: unknown): Chat | null {
  const c = obj(raw);
  if (typeof c.id !== "string") return null;
  const messages: Record<string, Message> = {};
  for (const m of Object.values(obj(c.messages))) {
    const msg = message(m);
    if (msg) messages[msg.id] = msg;
  }
  // Parents that no longer exist become roots, so nothing is orphaned.
  for (const m of Object.values(messages)) if (m.parentId && !messages[m.parentId]) m.parentId = null;
  const leafId = typeof c.leafId === "string" && messages[c.leafId] ? c.leafId : null;
  return {
    id: c.id,
    title: str(c.title, "Chat"),
    messages,
    leafId,
    createdAt: num(c.createdAt),
    updatedAt: num(c.updatedAt),
    model: str(c.model, "auto"),
    projectId: typeof c.projectId === "string" ? c.projectId : undefined,
    pinned: c.pinned === true || undefined,
  };
}

function project(raw: unknown, i: number): Project | null {
  const p = obj(raw);
  if (typeof p.name !== "string") return null;
  return {
    id: str(p.id, uid()),
    name: p.name,
    instructions: str(p.instructions),
    color: typeof p.color === "string" && p.color.startsWith("#") ? p.color : PROJECT_COLORS[i % PROJECT_COLORS.length],
    files: arr(p.files).map(attachment).filter((x): x is Attachment => !!x && x.kind === "text"),
    createdAt: num(p.createdAt),
  };
}

function settings(raw: unknown): Settings {
  const s = obj(raw);
  const keys = obj(s.keys);
  return {
    theme: s.theme === "light" || s.theme === "system" ? s.theme : "dark",
    defaultModel: str(s.defaultModel, "auto"),
    thinking: s.thinking === true,
    sendWith: s.sendWith === "ctrl-enter" ? "ctrl-enter" : "enter",
    instructions: str(s.instructions),
    keys: Object.fromEntries(Object.entries(keys).filter(([k, v]) => ["nvidia", "openai", "openrouter", "groq", "anthropic"].includes(k) && typeof v === "string" && v)),
    searchProvider: s.searchProvider === "brave" ? "brave" : "tavily",
    searchKey: str(s.searchKey),
  };
}

/** Accepts a v4 workspace (stored or imported) or a v3 one, and returns a clean v4. */
export function normalise(raw: unknown): Workspace {
  const w = obj(raw);
  if (w.version !== 4) return migrateV3(w);
  const chats = arr(w.chats).map(chat).filter((x): x is Chat => !!x);
  const projects = arr(w.projects).map(project).filter((x): x is Project => !!x);
  const activeId = typeof w.activeId === "string" && chats.some((c) => c.id === w.activeId) ? w.activeId : null;
  return { version: 4, chats, projects, settings: settings(w.settings), activeId };
}

/** KoreAI 0.4 kept each chat as a flat list of messages. */
export function migrateV3(w: Record<string, unknown>): Workspace {
  const chats: Chat[] = [];
  for (const raw of arr(w.chats)) {
    const c = obj(raw);
    if (typeof c.id !== "string") continue;
    const messages: Record<string, Message> = {};
    let parent: string | null = null;
    for (const rm of arr(c.messages)) {
      const m = obj(rm);
      if (m.role !== "user" && m.role !== "assistant") continue;
      const id = str(m.id, uid());
      const meta = obj(m.meta);
      messages[id] = {
        id,
        parentId: parent,
        role: m.role,
        content: str(m.content),
        createdAt: num(m.createdAt),
        reasoning: typeof m.reasoning === "string" && m.reasoning ? m.reasoning : undefined,
        meta: typeof meta.model === "string" ? { model: meta.model, tier: str(meta.tier) || undefined } : undefined,
        error: m.error === true ? str(m.content, "Error") : undefined,
        stopped: m.stopped === true || undefined,
      };
      parent = id;
    }
    if (!Object.keys(messages).length) continue;
    chats.push({
      id: c.id,
      title: str(c.title, "Chat"),
      messages,
      leafId: parent,
      createdAt: num(c.createdAt),
      updatedAt: num(c.updatedAt),
      model: "auto",
      projectId: typeof c.projectId === "string" ? c.projectId : undefined,
      pinned: c.pinned === true || undefined,
    });
  }
  const old = obj(w.settings);
  const memories = arr<{ text?: unknown }>(w.memories)
    .map((m) => (typeof m?.text === "string" ? m.text.trim() : ""))
    .filter(Boolean);
  const name = str(old.displayName).trim();
  const instructions = [name ? `My name is ${name}.` : "", memories.length ? `Things to remember about me:\n${memories.map((m) => `- ${m}`).join("\n")}` : ""]
    .filter(Boolean)
    .join("\n\n");
  const key = str(old.apiKey).trim();
  return {
    version: 4,
    chats,
    projects: arr(w.projects).map(project).filter((x): x is Project => !!x),
    settings: { ...DEFAULT_SETTINGS, thinking: old.thinking === true, sendWith: old.sendWith === "ctrl-enter" ? "ctrl-enter" : "enter", instructions, keys: key ? { nvidia: key } : {} },
    activeId: null,
  };
}
