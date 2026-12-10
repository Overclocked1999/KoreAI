"use client";

import { useMemo, useState } from "react";
import type { Chat, Project } from "@/lib/types";
import { Icon, Logo } from "./icons";
import { Menu } from "./ui";

export type ChatAction = "pin" | "rename" | "share" | "export-md" | "export-json" | "move" | "delete";

type Props = {
  chats: Chat[];
  projects: Project[];
  activeId: string | null;
  projectId: string | null;
  usage: string | null;
  open: boolean;
  onClose: () => void;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onSelectProject: (id: string | null) => void;
  onNewProject: () => void;
  onEditProject: (id: string) => void;
  onChatAction: (id: string, action: ChatAction) => void;
  onOpenSettings: () => void;
};

const DAY = 86_400_000;

function group(ts: number, now: number): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const t0 = start.getTime();
  if (ts >= t0) return "Today";
  if (ts >= t0 - DAY) return "Yesterday";
  if (ts >= t0 - 7 * DAY) return "Previous 7 days";
  if (ts >= t0 - 30 * DAY) return "Previous 30 days";
  return "Older";
}

function snippet(chat: Chat, q: string): string | null {
  const needle = q.toLowerCase();
  for (const m of Object.values(chat.messages)) {
    const i = m.content.toLowerCase().indexOf(needle);
    if (i >= 0) {
      const from = Math.max(0, i - 24);
      return (from > 0 ? "…" : "") + m.content.slice(from, i + needle.length + 40).replace(/\s+/g, " ");
    }
  }
  return null;
}

export function Sidebar(p: Props) {
  const [query, setQuery] = useState("");
  const [now] = useState(() => Date.now());
  const q = query.trim();

  const visible = useMemo(() => {
    const list = p.chats.filter((c) => Object.keys(c.messages).length && (!p.projectId || c.projectId === p.projectId));
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [p.chats, p.projectId]);

  const results = useMemo(() => {
    if (!q) return null;
    const needle = q.toLowerCase();
    return p.chats
      .filter((c) => Object.keys(c.messages).length)
      .map((c) => ({ chat: c, hit: c.title.toLowerCase().includes(needle) ? null : snippet(c, q), title: c.title.toLowerCase().includes(needle) }))
      .filter((r) => r.title || r.hit)
      .sort((a, b) => b.chat.updatedAt - a.chat.updatedAt)
      .slice(0, 40);
  }, [p.chats, q]);

  const groups = useMemo(() => {
    const out: { label: string; chats: Chat[] }[] = [];
    const pinned = visible.filter((c) => c.pinned);
    if (pinned.length) out.push({ label: "Pinned", chats: pinned });
    for (const c of visible.filter((c) => !c.pinned)) {
      const label = group(c.updatedAt, now);
      const last = out[out.length - 1];
      if (last && last.label === label) last.chats.push(c);
      else out.push({ label, chats: [c] });
    }
    return out;
  }, [visible, now]);

  const project = p.projects.find((x) => x.id === p.projectId);

  const row = (c: Chat, sub?: string | null) => (
    <div key={c.id} className={`chat-row${c.id === p.activeId ? " active" : ""}`}>
      <button className="chat-link" onClick={() => p.onSelectChat(c.id)} title={c.title}>
        <span className="chat-title">{c.title}</span>
        {sub && <span className="chat-snippet">{sub}</span>}
      </button>
      <Menu
        className="chat-menu"
        ariaLabel={`Actions for ${c.title}`}
        label={<Icon name="more" />}
        items={[
          { label: c.pinned ? "Unpin" : "Pin", onClick: () => p.onChatAction(c.id, "pin") },
          { label: "Rename", onClick: () => p.onChatAction(c.id, "rename") },
          { label: "Move to project", onClick: () => p.onChatAction(c.id, "move") },
          { label: "Share link", onClick: () => p.onChatAction(c.id, "share") },
          { label: "Export as Markdown", onClick: () => p.onChatAction(c.id, "export-md") },
          { label: "Export as JSON", onClick: () => p.onChatAction(c.id, "export-json") },
          "divider",
          { label: "Delete", danger: true, onClick: () => p.onChatAction(c.id, "delete") },
        ]}
      />
    </div>
  );

  return (
    <>
      <div className={`scrim${p.open ? " show" : ""}`} onClick={p.onClose} aria-hidden="true" />
      <aside className={`sidebar${p.open ? " open" : ""}`} aria-label="Chats and projects">
        <div className="brand">
          <Logo />
          <span>KoreAI</span>
          <button className="icon-btn mobile-only" onClick={p.onClose} aria-label="Close sidebar">
            <Icon name="close" />
          </button>
        </div>

        <button className="new-chat" onClick={p.onNewChat}>
          <Icon name="plus" />
          New chat
          <kbd>Ctrl Shift O</kbd>
        </button>

        <label className="side-search">
          <Icon name="search" size={14} />
          <span className="sr-only">Search chats</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" onKeyDown={(e) => e.key === "Escape" && setQuery("")} />
          {query && (
            <button className="icon-btn tiny" onClick={() => setQuery("")} aria-label="Clear search">
              <Icon name="close" size={12} />
            </button>
          )}
        </label>

        <div className="side-scroll">
          {results ? (
            <section>
              <h2 className="side-label">{results.length ? `${results.length} result${results.length === 1 ? "" : "s"}` : "No chats match"}</h2>
              {results.map((r) => row(r.chat, r.hit))}
            </section>
          ) : (
            <>
              <section>
                <div className="side-label-row">
                  <h2 className="side-label">Projects</h2>
                  <button className="icon-btn tiny" onClick={p.onNewProject} aria-label="New project" title="New project">
                    <Icon name="plus" size={13} />
                  </button>
                </div>
                {p.projects.map((pr) => (
                  <div key={pr.id} className={`project-row${pr.id === p.projectId ? " active" : ""}`}>
                    <button className="project-link" onClick={() => p.onSelectProject(pr.id === p.projectId ? null : pr.id)} aria-pressed={pr.id === p.projectId}>
                      <span className="project-dot" style={{ background: pr.color }} />
                      <span className="chat-title">{pr.name}</span>
                    </button>
                    <button className="icon-btn tiny row-action" onClick={() => p.onEditProject(pr.id)} aria-label={`Edit ${pr.name}`}>
                      <Icon name="edit" size={13} />
                    </button>
                  </div>
                ))}
                {!p.projects.length && (
                  <button className="project-link muted" onClick={p.onNewProject}>
                    <Icon name="folder" size={14} /> Create a project
                  </button>
                )}
              </section>

              {project && (
                <div className="project-filter">
                  Showing <b>{project.name}</b>
                  <button onClick={() => p.onSelectProject(null)}>Show all</button>
                </div>
              )}

              {groups.map((g) => (
                <section key={g.label}>
                  <h2 className="side-label">{g.label}</h2>
                  {g.chats.map((c) => row(c))}
                </section>
              ))}
              {!groups.length && <p className="side-empty">{project ? "No chats in this project yet." : "Your chats will appear here."}</p>}
            </>
          )}
        </div>

        <div className="side-foot">
          <div className="side-foot-text">
            <span>Chats stay in this browser</span>
            {p.usage && <span className="muted">{p.usage}</span>}
          </div>
          <button className="icon-btn" onClick={p.onOpenSettings} aria-label="Settings" title="Settings">
            <Icon name="settings" />
          </button>
        </div>
      </aside>
    </>
  );
}
