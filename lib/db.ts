/**
 * Browser storage. The workspace lives in IndexedDB (room for images and
 * long chats, unlike localStorage's ~5 MB). Nothing is sent to a server.
 */

import { emptyWorkspace, LEGACY_KEY, normalise } from "./storage";
import type { Workspace } from "./types";

const DB = "koreai";
const STORE = "kv";
const KEY = "workspace";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result as T);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

export async function loadWorkspace(): Promise<Workspace> {
  try {
    const stored = await tx<unknown>("readonly", (s) => s.get(KEY));
    if (stored) return normalise(stored);
  } catch {
    /* IndexedDB unavailable: fall through */
  }
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) return normalise(JSON.parse(legacy));
  } catch {
    /* ignore */
  }
  return emptyWorkspace();
}

export async function saveWorkspace(w: Workspace): Promise<void> {
  await tx("readwrite", (s) => s.put(w, KEY));
}

export async function clearWorkspace(): Promise<void> {
  await tx("readwrite", (s) => s.delete(KEY));
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}
