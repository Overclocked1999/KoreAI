"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadWorkspace, saveWorkspace } from "./db";
import type { Chat, Workspace } from "./types";

/** The workspace, loaded from IndexedDB and saved back at most every 1.5 s. */
export function useWorkspace() {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const latest = useRef<Workspace | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSave = useRef(0);

  useEffect(() => {
    let alive = true;
    loadWorkspace().then((w) => alive && setWs(w));
    return () => {
      alive = false;
    };
  }, []);

  const flush = useCallback(async () => {
    timer.current = null;
    lastSave.current = Date.now();
    if (!latest.current) return;
    try {
      await saveWorkspace(latest.current);
      setSaveError(null);
    } catch (err) {
      setSaveError((err as Error)?.message || "Could not save to browser storage.");
    }
  }, []);

  useEffect(() => {
    if (!ws) return;
    latest.current = ws;
    if (timer.current) return;
    const wait = Math.max(0, 1500 - (Date.now() - lastSave.current));
    timer.current = setTimeout(flush, wait);
  }, [ws, flush]);

  useEffect(() => {
    const onHide = () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void flush();
      }
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush]);

  const update = useCallback((fn: (w: Workspace) => Workspace) => setWs((w) => (w ? fn(w) : w)), []);

  const updateChat = useCallback(
    (id: string, fn: (c: Chat) => Chat) => setWs((w) => (w ? { ...w, chats: w.chats.map((c) => (c.id === id ? fn(c) : c)) } : w)),
    [],
  );

  return { ws, update, updateChat, saveError };
}
