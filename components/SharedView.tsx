"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loadWorkspace, saveWorkspace } from "@/lib/db";
import { decodeShare, type SharedChat } from "@/lib/share";
import { newChat, uid } from "@/lib/tree";
import type { Message } from "@/lib/types";
import { Icon, Logo } from "./icons";
import { Markdown } from "./Markdown";

export default function SharedView() {
  const [chat, setChat] = useState<SharedChat | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  useEffect(() => {
    try {
      const t = localStorage.getItem("koreai.theme");
      if (t === "light" || (t === "system" && !matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.dataset.theme = "light";
    } catch {
      /* ignore */
    }
    void decodeShare(location.hash).then(setChat);
  }, []);

  const continueHere = async () => {
    if (!chat) return;
    setSaving(true);
    const w = await loadWorkspace();
    const c = newChat();
    let parent: string | null = null;
    const t = Date.now();
    chat.messages.forEach((m, i) => {
      const id = uid() + i;
      c.messages[id] = { id, parentId: parent, role: m.role, content: m.content, createdAt: t + i, meta: m.model ? { model: m.model } : undefined } as Message;
      parent = id;
    });
    c.leafId = parent;
    c.title = chat.title;
    await saveWorkspace({ ...w, chats: [c, ...w.chats], activeId: c.id });
    router.push("/");
  };

  return (
    <div className="shared">
      <header className="shared-head">
        <Link href="/" className="brand">
          <Logo />
          <span>KoreAI</span>
        </Link>
        <span className="muted">Shared chat · read only</span>
        <span className="spacer" />
        {chat && (
          <button className="btn primary" onClick={continueHere} disabled={saving}>
            <Icon name="branch" size={14} /> Continue this chat
          </button>
        )}
      </header>
      <main className="shared-body">
        {chat === undefined && <p className="muted">Opening…</p>}
        {chat === null && (
          <div className="welcome">
            <h1>This link doesn&apos;t work</h1>
            <p className="welcome-sub">It may have been cut off when it was copied. Ask for the full link.</p>
          </div>
        )}
        {chat && (
          <div className="thread">
            <h1 className="shared-title">{chat.title}</h1>
            {chat.messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="msg user">
                  <div className="bubble">{m.content}</div>
                </div>
              ) : (
                <div key={i} className="msg assistant">
                  <span className="avatar">
                    <Logo size={28} />
                  </span>
                  <div className="msg-body">
                    <Markdown text={m.content} />
                    {m.model && <div className="msg-meta solo">{m.model}</div>}
                  </div>
                </div>
              ),
            )}
          </div>
        )}
      </main>
    </div>
  );
}
