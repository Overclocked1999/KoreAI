/**
 * Browser persistence for the workspace. Everything lives in localStorage
 * under a single versioned key; data from 0.3.x (koreai.*.v2) is migrated
 * on first load.
 */

import { DEFAULT_SETTINGS, type Chat, type FileItem, type Memory, type Project, type Workspace } from "./types";

export const STORAGE_KEY = "koreai.workspace.v3";
const LEGACY = { chats: "koreai.chats.v2", memories: "koreai.memories.v2", projects: "koreai.projects.v2", active: "koreai.active.v2" };

export const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function newChat(model: Chat["model"] = "auto", projectId?: string): Chat {
  const t = Date.now();
  return { id: uid(), title: "New conversation", messages: [], createdAt: t, updatedAt: t, model, projectId };
}

export function emptyWorkspace(): Workspace {
  const chat = newChat();
  return { version: 3, chats: [chat], memories: [], projects: [], files: [], settings: { ...DEFAULT_SETTINGS }, activeId: chat.id };
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Normalise anything that looks like a workspace (stored, imported or legacy). */
export function normalise(raw: Partial<Workspace> & Record<string, unknown>): Workspace {
  const chats = arr<Chat>(raw.chats)
    .filter((c) => c && typeof c.id === "string")
    .map((c) => ({
      ...c,
      title: typeof c.title === "string" ? c.title : "Conversation",
      messages: arr<Chat["messages"][number]>(c.messages).filter((m) => m && (m.role === "user" || m.role === "assistant")),
      createdAt: c.createdAt ?? c.updatedAt ?? Date.now(),
      updatedAt: c.updatedAt ?? Date.now(),
      model: (["auto", "light", "medium", "heavy"] as const).includes(c.model) ? c.model : "auto",
    }));
  const memories = arr<Memory & { category?: string }>(raw.memories)
    .filter((m) => m && typeof m.text === "string")
    .map(({ id, text, createdAt }) => ({ id: id ?? uid(), text, createdAt: createdAt ?? Date.now() }));
  const projects = arr<Project>(raw.projects)
    .filter((p) => p && typeof p.name === "string")
    .map((p, i) => ({
      id: p.id ?? uid(),
      name: p.name,
      description: typeof p.description === "string" ? p.description : "",
      instructions: typeof p.instructions === "string" ? p.instructions : "",
      color: typeof p.color === "string" && p.color.startsWith("#") ? p.color : ["#7dd3fc", "#86efac", "#fcd34d"][i % 3],
      createdAt: p.createdAt ?? Date.now(),
    }));
  const files = arr<FileItem>(raw.files).filter((f) => f && typeof f.content === "string" && typeof f.name === "string");
  const settings = { ...DEFAULT_SETTINGS, ...(raw.settings && typeof raw.settings === "object" ? raw.settings : {}) };

  const list = chats.length ? chats : [newChat(settings.defaultTier)];
  const activeId = typeof raw.activeId === "string" && list.some((c) => c.id === raw.activeId) ? raw.activeId : list[0].id;
  return { version: 3, chats: list, memories, projects, files, settings, activeId };
}

export function loadWorkspace(): Workspace {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return normalise(JSON.parse(stored));

    const legacyChats = localStorage.getItem(LEGACY.chats);
    if (legacyChats) {
      return normalise({
        chats: JSON.parse(legacyChats),
        memories: JSON.parse(localStorage.getItem(LEGACY.memories) || "[]"),
        projects: JSON.parse(localStorage.getItem(LEGACY.projects) || "[]"),
        activeId: localStorage.getItem(LEGACY.active) || "",
      });
    }
  } catch {
    /* corrupt storage: start fresh rather than crash */
  }
  return emptyWorkspace();
}

export type SaveResult = { ok: true; bytes: number } | { ok: false; error: string };

export function saveWorkspace(ws: Workspace): SaveResult {
  try {
    const data = JSON.stringify(ws);
    localStorage.setItem(STORAGE_KEY, data);
    return { ok: true, bytes: data.length * 2 };
  } catch {
    return { ok: false, error: "Browser storage is full. Delete large files or old chats, or export a backup." };
  }
}

/** Export without the API key, so a shared backup never leaks it. */
export function exportWorkspace(ws: Workspace): string {
  return JSON.stringify({ ...ws, settings: { ...ws.settings, apiKey: "" }, exportedAt: new Date().toISOString(), app: "KoreAI" }, null, 2);
}

export function importWorkspace(text: string, current: Workspace): Workspace {
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.chats)) throw new Error("This file is not a KoreAI backup.");
  const ws = normalise(raw);
  return { ...ws, settings: { ...ws.settings, apiKey: current.settings.apiKey } };
}
