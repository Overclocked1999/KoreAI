"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { formatBytes, MAX_ATTACH_PER_MESSAGE } from "@/lib/files";
import type { FileItem, Settings } from "@/lib/types";

export type Mode = "chat" | "build" | "review";

type Props = {
  value: string;
  onChange: (v: string) => void;
  mode: Mode;
  onMode: (m: Mode) => void;
  attachments: FileItem[];
  onRemoveAttachment: (id: string) => void;
  onPickFiles: (files: FileList | File[]) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  sendWith: Settings["sendWith"];
  focusSignal: number;
};

const PLACEHOLDER: Record<Mode, string> = {
  chat: "Message KoreAI…",
  build: "Describe the app or change you want built…",
  review: "Paste code or attach files to review…",
};

export function Composer(p: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [p.value]);

  useEffect(() => {
    ref.current?.focus();
  }, [p.focusSignal]);

  const canSend = !p.busy && (p.value.trim().length > 0 || p.attachments.length > 0);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const send = p.sendWith === "enter" ? !e.shiftKey && !ctrl : ctrl;
    if (send) {
      e.preventDefault();
      if (canSend) p.onSend();
    }
  };

  return (
    <div className="composer-area">
      <div
        className={`composer-shell${drag ? " drag" : ""}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDrag(true);
          }
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) p.onPickFiles(e.dataTransfer.files);
        }}
      >
        <div className="composer-tools" role="tablist" aria-label="Mode">
          {(["chat", "build", "review"] as Mode[]).map((m) => (
            <button key={m} role="tab" aria-selected={p.mode === m} className={p.mode === m ? "tool-active" : ""} onClick={() => p.onMode(m)}>
              {m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
          <span className="composer-spacer" />
          <button onClick={() => fileRef.current?.click()} disabled={p.attachments.length >= MAX_ATTACH_PER_MESSAGE} title="Attach text or code files (max 200 KB each)">
            ＋ Attach
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) p.onPickFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {p.attachments.length > 0 && (
          <div className="attach-row pending">
            {p.attachments.map((f) => (
              <span key={f.id} className="attach-chip">
                ▤ {f.name} <small>{formatBytes(f.size)}</small>
                <button onClick={() => p.onRemoveAttachment(f.id)} aria-label={`Remove ${f.name}`}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea ref={ref} rows={1} value={p.value} onChange={(e) => p.onChange(e.target.value)} onKeyDown={onKey} placeholder={drag ? "Drop files to attach…" : PLACEHOLDER[p.mode]} aria-label="Message" />

        <div className="composer-bottom">
          <div className="composer-hints">
            <span>
              <kbd>{p.sendWith === "enter" ? "Enter" : "Ctrl+Enter"}</kbd> send
            </span>
            <span>
              <kbd>{p.sendWith === "enter" ? "Shift+Enter" : "Enter"}</kbd> newline
            </span>
            <span>
              <kbd>Ctrl+K</kbd> commands
            </span>
          </div>
          {p.busy ? (
            <button className="send stop" onClick={p.onStop} aria-label="Stop generating">
              ■
            </button>
          ) : (
            <button className="send" disabled={!canSend} onClick={p.onSend} aria-label="Send">
              ↑
            </button>
          )}
        </div>
      </div>
      <div className="composer-disclaimer">KoreAI can make mistakes. Review generated code before running it.</div>
    </div>
  );
}
