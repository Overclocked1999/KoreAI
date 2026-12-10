"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { readAttachment } from "@/lib/client";
import { uid } from "@/lib/tree";
import type { Attachment } from "@/lib/types";
import { Icon } from "./icons";

export type ComposerHandle = { focus: () => void; setText: (t: string) => void; addFiles: (files: File[]) => void };

type Props = {
  streaming: boolean;
  sendWith: "enter" | "ctrl-enter";
  thinking: boolean;
  search: boolean;
  searchReady: boolean;
  visionWarning: boolean;
  onToggleThinking: () => void;
  onToggleSearch: () => void;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  onError: (msg: string) => void;
};

const MAX_FILES = 10;

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(p, ref) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const addFiles = useCallback(
    async (list: File[]) => {
      if (!list.length) return;
      setBusy(true);
      const added: Attachment[] = [];
      for (const f of list.slice(0, MAX_FILES)) {
        try {
          added.push(await readAttachment(f, uid()));
        } catch (err) {
          p.onError((err as Error).message);
        }
      }
      setFiles((prev) => [...prev, ...added].slice(0, MAX_FILES));
      setBusy(false);
    },
    [p],
  );

  useImperativeHandle(ref, () => ({ focus: () => ta.current?.focus(), setText: (t) => setText(t), addFiles: (f) => void addFiles(f) }), [addFiles]);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [text]);

  const canSend = !p.streaming && !busy && (text.trim().length > 0 || files.length > 0);

  const send = () => {
    if (!canSend) return;
    p.onSend(text.trim(), files);
    setText("");
    setFiles([]);
  };

  return (
    <div
      className={`composer${drag ? " drag" : ""}`}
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
        void addFiles([...e.dataTransfer.files]);
      }}
    >
      {files.length > 0 && (
        <div className="chips">
          {files.map((f) => (
            <span key={f.id} className="chip">
              {f.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.data} alt="" />
              ) : (
                <Icon name="file" size={14} />
              )}
              <span className="chip-name">{f.name}</span>
              <button onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name}`}>
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <label htmlFor="composer-input" className="sr-only">
        Message
      </label>
      <textarea
        id="composer-input"
        ref={ta}
        rows={1}
        value={text}
        placeholder={drag ? "Drop files to attach" : "Message KoreAI…"}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
          if (imgs.length) {
            e.preventDefault();
            void addFiles(imgs);
          }
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          const mod = e.ctrlKey || e.metaKey;
          if ((p.sendWith === "enter" && !e.shiftKey && !mod) || (p.sendWith === "ctrl-enter" && mod)) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="composer-bar">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept="image/*,.txt,.md,.csv,.json,.js,.ts,.tsx,.jsx,.py,.rs,.go,.java,.c,.h,.cpp,.cs,.rb,.php,.sh,.yaml,.yml,.toml,.html,.css,.sql,.xml,.log,.ini,.cfg,.conf,.env.example,.kt,.swift,.lua,.tf"
          onChange={(e) => {
            void addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button className="bar-btn icon" onClick={() => picker.current?.click()} aria-label="Attach files" title="Attach images or text files">
          <Icon name="attach" />
        </button>
        <button
          className={`bar-btn${p.search ? " on" : ""}`}
          onClick={p.onToggleSearch}
          aria-pressed={p.search}
          title={p.searchReady ? "Search the web before answering" : "Add a search key in Settings to use web search"}
        >
          <Icon name="globe" size={14} />
          <span>Search</span>
        </button>
        <button className={`bar-btn${p.thinking ? " on" : ""}`} onClick={p.onToggleThinking} aria-pressed={p.thinking} title="Let reasoning models think before answering">
          <Icon name="bulb" size={14} />
          <span>Think</span>
        </button>
        {p.visionWarning && files.some((f) => f.kind === "image") && <span className="bar-note">This model may not read images</span>}
        {p.streaming ? (
          <button className="send stop" onClick={p.onStop} aria-label="Stop generating" title="Stop (Esc)">
            <Icon name="stop" />
          </button>
        ) : (
          <button className="send" onClick={send} disabled={!canSend} aria-label="Send message">
            <Icon name="send" />
          </button>
        )}
      </div>
    </div>
  );
});
