"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Chat } from "@/lib/types";

export type Command = { id: string; label: string; hint?: string; group: string; run: () => void };

export function CommandPalette({ commands, chats, onOpenChat, onClose }: { commands: Command[]; chats: Chat[]; onOpenChat: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<Command[]>(() => {
    const query = q.trim().toLowerCase();
    const chatItems: Command[] = [...chats]
      .filter((c) => c.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((c) => ({ id: `chat:${c.id}`, label: c.title, hint: c.archived ? "archived" : undefined, group: "Chats", run: () => onOpenChat(c.id) }));
    const all = [...commands, ...chatItems];
    if (!query) return [...commands, ...chatItems.slice(0, 6)];
    return all.filter((c) => c.label.toLowerCase().includes(query) || c.group.toLowerCase().includes(query)).slice(0, 30);
  }, [q, commands, chats, onOpenChat]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };

  let lastGroup = "";
  return (
    <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => { setQ(e.target.value); setIndex(0); }}
          placeholder="Search chats or run a command…"
          aria-label="Search commands"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(items[index]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <div className="palette-list" ref={listRef} role="listbox">
          {items.map((c, i) => {
            const header = c.group !== lastGroup ? <div className="palette-group">{c.group}</div> : null;
            lastGroup = c.group;
            return (
              <div key={c.id}>
                {header}
                <button data-i={i} role="option" aria-selected={i === index} className={i === index ? "active" : ""} onMouseEnter={() => setIndex(i)} onClick={() => run(c)}>
                  <span>{c.label}</span>
                  {c.hint && <kbd>{c.hint}</kbd>}
                </button>
              </div>
            );
          })}
          {!items.length && <div className="palette-empty">Nothing matches “{q}”.</div>}
        </div>
      </div>
    </div>
  );
}
