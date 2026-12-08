"use client";

import { memo, useState } from "react";
import { Markdown } from "./Markdown";
import { copyText } from "./ui";
import { tokensPerSecond } from "@/lib/client";
import { formatBytes } from "@/lib/files";
import type { FileItem, Message } from "@/lib/types";

type Props = {
  message: Message;
  streaming: boolean;
  isLast: boolean;
  userInitial: string;
  showReasoning: boolean;
  files: Map<string, FileItem>;
  onRegenerate?: () => void;
  onRemember?: (text: string) => void;
  onOpenSettings?: () => void;
};

const TIER_LABEL: Record<string, string> = { light: "Light", medium: "Medium", heavy: "Heavy" };

function shortModel(id?: string) {
  return id ? id.split("/").pop() : undefined;
}

function MessageItemImpl({ message: m, streaming, isLast, userInitial, showReasoning, files, onRegenerate, onRemember, onOpenSettings }: Props) {
  const [copied, setCopied] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const isUser = m.role === "user";
  const tps = tokensPerSecond(m.meta);
  const waiting = streaming && !m.content && !m.reasoning;
  const reasoningLive = streaming && !!m.reasoning && !m.content;

  const copy = async () => {
    if (await copyText(m.content)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <article className={`message ${m.role}${m.error ? " error" : ""}`}>
      <div className="message-avatar" aria-hidden>
        {isUser ? userInitial : "K"}
      </div>
      <div className="message-main">
        <div className="message-meta">
          <strong>{isUser ? "You" : "KoreAI"}</strong>
          <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          {!isUser && m.meta?.tier && (
            <span className={`tier-chip tier-${m.meta.tier}`} title={m.meta.reason === "manual" ? "Chosen manually" : `Auto: ${m.meta.reason}`}>
              {TIER_LABEL[m.meta.tier] ?? m.meta.tier}
              {m.meta.reason && m.meta.reason !== "manual" ? " · auto" : ""}
            </span>
          )}
        </div>

        {isUser && m.attachments?.length ? (
          <div className="attach-row">
            {m.attachments.map((id) => {
              const f = files.get(id);
              return (
                <span key={id} className={`attach-chip${f ? "" : " missing"}`} title={f ? f.name : "File deleted"}>
                  ▤ {f ? f.name : "deleted file"}
                  {f && <small>{formatBytes(f.size)}</small>}
                </span>
              );
            })}
          </div>
        ) : null}

        {!isUser && showReasoning && m.reasoning && (
          <div className={`thinking${reasoningLive ? " live" : ""}`}>
            <button className="thinking-head" onClick={() => setThinkingOpen((v) => !v)} aria-expanded={thinkingOpen || reasoningLive}>
              <span className="thinking-dot" />
              {reasoningLive ? "Thinking…" : "Reasoning"}
              <small>{m.reasoning.length.toLocaleString("en-US")} chars</small>
              <span className="chev">{thinkingOpen || reasoningLive ? "▾" : "▸"}</span>
            </button>
            {(thinkingOpen || reasoningLive) && <div className="thinking-body">{m.reasoning}</div>}
          </div>
        )}

        {waiting ? (
          <div className="typing" aria-label="Waiting for the model">
            <span />
            <span />
            <span />
          </div>
        ) : isUser ? (
          <div className="user-text">{m.content}</div>
        ) : m.error ? (
          <div className="error-box">
            <strong>Something went wrong</strong>
            <p>{m.content}</p>
            <div className="error-actions">
              {onRegenerate && <button onClick={onRegenerate}>↻ Retry</button>}
              {/key|Settings/i.test(m.content) && onOpenSettings && <button onClick={onOpenSettings}>Open settings</button>}
            </div>
          </div>
        ) : (
          <>
            <Markdown text={m.content} />
            {streaming && m.content && <span className="caret" aria-hidden />}
          </>
        )}

        {!streaming && !m.error && m.content && (
          <div className="msg-foot">
            <div className="msg-actions">
              <button onClick={copy} title="Copy message">
                {copied ? "✓ Copied" : "⧉ Copy"}
              </button>
              {!isUser && isLast && onRegenerate && (
                <button onClick={onRegenerate} title="Generate a new reply">
                  ↻ Regenerate
                </button>
              )}
              {isUser && onRemember && (
                <button onClick={() => onRemember(m.content)} title="Save this to memory">
                  ◇ Remember
                </button>
              )}
            </div>
            {!isUser && m.meta && (
              <div className="msg-stats">
                {m.meta.model && <span title={m.meta.model}>{shortModel(m.meta.model)}</span>}
                {m.meta.firstTokenMs !== undefined && <span title="Time to first token">{(m.meta.firstTokenMs / 1000).toFixed(1)}s TTFT</span>}
                {tps && <span title={m.meta.tokensEstimated ? "Estimated from text length" : "Reported by the API"}>{m.meta.tokensEstimated ? "~" : ""}{tps} tok/s</span>}
                {m.stopped && <span className="stopped">stopped</span>}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export const MessageItem = memo(MessageItemImpl);
