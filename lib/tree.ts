/**
 * Conversation trees. A chat stores every message with a parent; the screen
 * shows one branch, from the root to `leafId`. Editing a message or asking
 * for another answer adds a sibling instead of overwriting, so nothing is lost.
 */

import type { Chat, Message } from "./types";

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function newChat(model = "auto", projectId?: string): Chat {
  const t = Date.now();
  return { id: uid(), title: "New chat", messages: {}, leafId: null, createdAt: t, updatedAt: t, model, projectId };
}

/** The visible branch, root first. */
export function branch(chat: Chat, leafId = chat.leafId): Message[] {
  const out: Message[] = [];
  const seen = new Set<string>();
  let id = leafId;
  while (id && chat.messages[id] && !seen.has(id)) {
    seen.add(id);
    out.push(chat.messages[id]);
    id = chat.messages[id].parentId;
  }
  return out.reverse();
}

export function children(chat: Chat, parentId: string | null): Message[] {
  return Object.values(chat.messages)
    .filter((m) => m.parentId === parentId)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

/** A message's siblings including itself, oldest first, and its position. */
export function siblings(chat: Chat, id: string): { list: Message[]; index: number } {
  const m = chat.messages[id];
  if (!m) return { list: [], index: -1 };
  const list = children(chat, m.parentId);
  return { list, index: list.findIndex((x) => x.id === id) };
}

/** Follow the newest child from a message down to a leaf. */
export function newestLeaf(chat: Chat, fromId: string): string {
  let id = fromId;
  for (;;) {
    const kids = children(chat, id);
    if (!kids.length) return id;
    id = kids[kids.length - 1].id;
  }
}

export function addMessage(chat: Chat, msg: Message): Chat {
  return { ...chat, messages: { ...chat.messages, [msg.id]: msg }, leafId: msg.id, updatedAt: Date.now() };
}

export function updateMessage(chat: Chat, id: string, patch: Partial<Message>): Chat {
  const m = chat.messages[id];
  if (!m) return chat;
  return { ...chat, messages: { ...chat.messages, [id]: { ...m, ...patch } }, updatedAt: Date.now() };
}

/** Show the previous (-1) or next (+1) sibling of a message, and its newest branch. */
export function switchSibling(chat: Chat, id: string, dir: -1 | 1): Chat {
  const { list, index } = siblings(chat, id);
  const next = list[index + dir];
  if (!next) return chat;
  return { ...chat, leafId: newestLeaf(chat, next.id) };
}

/** Remove a message and everything under it. */
export function removeSubtree(chat: Chat, id: string): Chat {
  const drop = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of Object.values(chat.messages)) {
      if (m.parentId && drop.has(m.parentId) && !drop.has(m.id)) {
        drop.add(m.id);
        grew = true;
      }
    }
  }
  const messages = Object.fromEntries(Object.entries(chat.messages).filter(([k]) => !drop.has(k)));
  const parent = chat.messages[id]?.parentId ?? null;
  let leafId = chat.leafId && !drop.has(chat.leafId) ? chat.leafId : parent;
  if (leafId && !messages[leafId]) leafId = null;
  return { ...chat, messages, leafId, updatedAt: Date.now() };
}

export const messageCount = (chat: Chat) => Object.keys(chat.messages).length;

export function titleFrom(text: string): string {
  const clean = text.replace(/```[\s\S]*?```/g, " ").replace(/[#>*_`[\]]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 48 ? `${clean.slice(0, 46).replace(/\s+\S*$/, "")}…` : clean;
}
