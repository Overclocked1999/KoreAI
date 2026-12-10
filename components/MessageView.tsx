"use client";

import { memo, useEffect, useRef, useState } from "react";
import type { Artifact } from "@/lib/artifacts";
import type { Message } from "@/lib/types";
import { Icon, Logo } from "./icons";
import { Markdown } from "./Markdown";
import { copyText } from "./ui";

type Props = {
  msg: Message;
  sibling: { index: number; count: number };
  streaming: boolean;
  busy: boolean;
  activeArtifact: string | null;
  onEdit: (id: string, text: string) => void;
  onRegenerate: (id: string) => void;
  onSwitch: (id: string, dir: -1 | 1) => void;
  onBranch: (id: string) => void;
  onOpenArtifact: (msgId: string, a: Artifact) => void;
  onImage: (src: string) => void;
};

function Switcher({ id, sibling, onSwitch, disabled }: { id: string; sibling: Props["sibling"]; onSwitch: Props["onSwitch"]; disabled: boolean }) {
  if (sibling.count < 2) return null;
  return (
    <span className="switcher">
      <button onClick={() => onSwitch(id, -1)} disabled={disabled || sibling.index === 0} aria-label="Previous version">
        <Icon name="chevronLeft" size={13} />
      </button>
      <span>
        {sibling.index + 1} / {sibling.count}
      </span>
      <button onClick={() => onSwitch(id, 1)} disabled={disabled || sibling.index === sibling.count - 1} aria-label="Next version">
        <Icon name="chevronRight" size={13} />
      </button>
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="act"
      aria-label="Copy"
      title="Copy"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        }
      }}
    >
      <Icon name={done ? "check" : "copy"} />
    </button>
  );
}

function seconds(ms?: number) {
  if (ms === undefined) return "";
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;
}

function Thinking({ text, live, ms }: { text: string; live: boolean; ms?: number }) {
  const [open, setOpen] = useState(false);
  const shown = open || live;
  return (
    <div className={`thinking${shown ? " open" : ""}`}>
      <button className="thinking-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={shown}>
        <Icon name="chevronRight" size={12} className="chev" />
        {live ? <span className="shimmer">Thinking…</span> : ms ? `Thought for ${seconds(ms)}` : "Reasoning"}
      </button>
      {shown && <div className="thinking-body">{text}</div>}
    </div>
  );
}

function UserMessage(p: Props) {
  const { msg } = p;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing && ta.current) {
      ta.current.focus();
      ta.current.style.height = "auto";
      ta.current.style.height = `${ta.current.scrollHeight}px`;
    }
  }, [editing, draft]);

  const images = (msg.attachments ?? []).filter((a) => a.kind === "image");
  const files = (msg.attachments ?? []).filter((a) => a.kind === "text");

  return (
    <div className="msg user">
      {(images.length > 0 || files.length > 0) && (
        <div className="msg-files">
          {images.map((a) => (
            <button key={a.id} className="thumb" onClick={() => p.onImage(a.data)} aria-label={`View ${a.name}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.data} alt={a.name} />
            </button>
          ))}
          {files.map((a) => (
            <span key={a.id} className="file-chip">
              <Icon name="file" size={14} />
              {a.name} · {a.size < 1024 ? `${a.size} B` : `${(a.size / 1024).toFixed(1)} KB`}
            </span>
          ))}
        </div>
      )}
      {editing ? (
        <div className="edit-box">
          <label className="sr-only" htmlFor={`edit-${msg.id}`}>
            Edit message
          </label>
          <textarea
            id={`edit-${msg.id}`}
            ref={ta}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (draft.trim()) {
                  setEditing(false);
                  p.onEdit(msg.id, draft.trim());
                }
              }
            }}
          />
          <div className="edit-actions">
            <button className="btn ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={!draft.trim() || p.busy}
              onClick={() => {
                setEditing(false);
                p.onEdit(msg.id, draft.trim());
              }}
            >
              Send
            </button>
          </div>
        </div>
      ) : (
        msg.content && <div className="bubble">{msg.content}</div>
      )}
      {!editing && (
        <div className="msg-actions">
          <Switcher id={msg.id} sibling={p.sibling} onSwitch={p.onSwitch} disabled={p.busy} />
          <CopyButton text={msg.content} />
          <button
            className="act"
            aria-label="Edit message"
            title="Edit"
            disabled={p.busy}
            onClick={() => {
              setDraft(msg.content);
              setEditing(true);
            }}
          >
            <Icon name="edit" />
          </button>
        </div>
      )}
    </div>
  );
}

function AssistantMessage(p: Props) {
  const { msg, streaming } = p;
  const waiting = streaming && !msg.content && !msg.reasoning;
  const meta = msg.meta;
  return (
    <div className="msg assistant">
      <span className="avatar">
        <Logo size={28} />
      </span>
      <div className="msg-body">
        {msg.reasoning && <Thinking text={msg.reasoning} live={streaming && !msg.content} ms={meta?.reasoningMs} />}
        {waiting && (
          <div className="typing" aria-label="Waiting for the answer">
            <span />
            <span />
            <span />
          </div>
        )}
        {msg.content && (
          <Markdown
            text={msg.content}
            streaming={streaming}
            activeArtifact={p.activeArtifact}
            onOpenArtifact={(a) => p.onOpenArtifact(msg.id, a)}
          />
        )}
        {msg.sources && msg.sources.length > 0 && (
          <ol className="sources" aria-label="Sources">
            {msg.sources.map((s, i) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" title={s.url}>
                  <span className="src-n">{i + 1}</span>
                  <span className="src-title">{s.title}</span>
                  <span className="src-host">{(() => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return ""; } })()}</span>
                </a>
              </li>
            ))}
          </ol>
        )}
        {msg.error && (
          <div className="msg-error" role="alert">
            <Icon name="warning" />
            <span>{msg.error}</span>
          </div>
        )}
        {msg.stopped && !msg.error && <div className="msg-note">Stopped</div>}
        {!streaming && (
          <div className="msg-actions">
            <Switcher id={msg.id} sibling={p.sibling} onSwitch={p.onSwitch} disabled={p.busy} />
            {msg.content && <CopyButton text={msg.content} />}
            <button className="act" aria-label="Regenerate" title="Try again" disabled={p.busy} onClick={() => p.onRegenerate(msg.id)}>
              <Icon name="refresh" />
            </button>
            {msg.content && (
              <button className="act" aria-label="Branch into a new chat" title="Branch into a new chat" disabled={p.busy} onClick={() => p.onBranch(msg.id)}>
                <Icon name="branch" />
              </button>
            )}
            {meta?.model && (
              <span className="msg-meta">
                {meta.model}
                {meta.tier ? ` · auto: ${meta.tier}` : ""}
                {meta.totalMs !== undefined ? ` · ${seconds(meta.totalMs)}` : ""}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageViewImpl(p: Props) {
  return p.msg.role === "user" ? <UserMessage {...p} /> : <AssistantMessage {...p} />;
}

export const MessageView = memo(MessageViewImpl);
