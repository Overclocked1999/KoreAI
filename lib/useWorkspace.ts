"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { emptyWorkspace, loadWorkspace, newChat, saveWorkspace, uid } from "./storage";
import type { Chat, FileItem, Message, Project, Settings, Workspace } from "./types";

/**
 * Workspace state with debounced persistence. Streaming updates many times a
 * second; writing the whole workspace to localStorage on every token was the
 * main source of lag in 0.3.x, so saves are coalesced and flushed on exit.
 */
export function useWorkspace(onStorageError: (msg: string) => void) {
  // Rendered client-only (see app/page.tsx), so storage can be read up front.
  const [ws, setWs] = useState<Workspace>(() => (typeof window === "undefined" ? emptyWorkspace() : loadWorkspace()));
  const [bytes, setBytes] = useState(0);
  const latest = useRef(ws);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorCb = useRef(onStorageError);
  useEffect(() => {
    errorCb.current = onStorageError;
  }, [onStorageError]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const r = saveWorkspace(latest.current);
    if (r.ok) setBytes(r.bytes);
    else errorCb.current(r.error);
  }, []);

  useEffect(() => {
    latest.current = ws;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
  }, [ws, flush]);

  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
    };
  }, [flush]);

  const update = useCallback((fn: (w: Workspace) => Workspace) => setWs(fn), []);

  const updateChat = useCallback((id: string, fn: (c: Chat) => Chat) => {
    setWs((w) => ({ ...w, chats: w.chats.map((c) => (c.id === id ? fn(c) : c)) }));
  }, []);

  const updateMessage = useCallback((chatId: string, msgId: string, fn: (m: Message) => Message) => {
    setWs((w) => ({
      ...w,
      chats: w.chats.map((c) => (c.id === chatId ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) } : c)),
    }));
  }, []);

  const createChat = useCallback((projectId?: string) => {
    setWs((w) => {
      // Reuse an untouched empty chat instead of piling up blanks.
      const blank = w.chats.find((c) => !c.archived && c.messages.length === 0 && c.projectId === projectId);
      if (blank) return { ...w, activeId: blank.id };
      const c = newChat(w.settings.defaultTier, projectId);
      return { ...w, chats: [c, ...w.chats], activeId: c.id };
    });
  }, []);

  const deleteChat = useCallback((id: string) => {
    setWs((w) => {
      let chats = w.chats.filter((c) => c.id !== id);
      if (!chats.some((c) => !c.archived)) chats = [newChat(w.settings.defaultTier), ...chats];
      const activeId = w.activeId === id ? chats.find((c) => !c.archived)!.id : w.activeId;
      return { ...w, chats, activeId };
    });
  }, []);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setWs((w) => ({ ...w, settings: { ...w.settings, ...patch } }));
  }, []);

  const addFiles = useCallback((items: Omit<FileItem, "id" | "createdAt">[]) => {
    const created = items.map((f) => ({ ...f, id: uid(), createdAt: Date.now() }));
    setWs((w) => ({ ...w, files: [...created, ...w.files] }));
    return created;
  }, []);

  const saveProject = useCallback((p: Omit<Project, "id" | "createdAt"> & { id?: string }) => {
    setWs((w) =>
      p.id
        ? { ...w, projects: w.projects.map((x) => (x.id === p.id ? { ...x, ...p, id: x.id } : x)) }
        : { ...w, projects: [...w.projects, { ...p, id: uid(), createdAt: Date.now() }] },
    );
  }, []);

  return { ws, bytes, update, updateChat, updateMessage, createChat, deleteChat, setSettings, addFiles, saveProject, flush };
}
