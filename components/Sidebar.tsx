"use client";

import { useMemo, useState } from "react";
import { Menu } from "./ui";
import type { Chat, Project, Tab } from "@/lib/types";

export type Status = { state: "checking" | "ready" | "nokey" | "error" | "offline"; label: string; detail?: string };

type Props = {
  open: boolean;
  onToggle: () => void;
  tab: Tab;
  onTab: (t: Tab) => void;
  chats: Chat[];
  projects: Project[];
  activeId: string;
  projectFilter: string | null;
  onProjectFilter: (id: string | null) => void;
  memoryCount: number;
  fileCount: number;
  streamingChatId: string | null;
  status: Status;
  displayName: string;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onRename: (c: Chat) => void;
  onMove: (c: Chat) => void;
  onPatch: (id: string, patch: Partial<Chat>) => void;
  onDelete: (c: Chat) => void;
  onExport: (c: Chat) => void;
};

const NAV: [Tab, string, string][] = [
  ["chat", "Chats", "◫"],
  ["projects", "Projects", "▦"],
  ["memory", "Memory", "◇"],
  ["files", "Files", "▤"],
  ["settings", "Settings", "⚙"],
];

export function Sidebar(p: Props) {
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const project = p.projects.find((x) => x.id === p.projectFilter);

  const { pinned, recent, archived } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (c: Chat) =>
      (!p.projectFilter || c.projectId === p.projectFilter) &&
      (!q || c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q)));
    const sorted = [...p.chats].sort((a, b) => b.updatedAt - a.updatedAt).filter(match);
    return {
      pinned: sorted.filter((c) => c.pinned && !c.archived),
      recent: sorted.filter((c) => !c.pinned && !c.archived),
      archived: sorted.filter((c) => c.archived),
    };
  }, [p.chats, p.projectFilter, search]);

  const row = (c: Chat) => {
    const proj = p.projects.find((x) => x.id === c.projectId);
    return (
      <div key={c.id} className={`chat-row${c.id === p.activeId && p.tab === "chat" ? " selected" : ""}`}>
        <button className="chat-open" onClick={() => p.onOpenChat(c.id)} title={c.title}>
          <span className="chat-dot" style={proj ? { color: proj.color } : undefined}>
            {p.streamingChatId === c.id ? <span className="mini-spin" /> : c.pinned ? "★" : proj ? "●" : "○"}
          </span>
          <span className="chat-title">{c.title}</span>
        </button>
        <Menu
          label="•••"
          className="row-more"
          items={
            c.archived
              ? [
                  { label: "Restore", onClick: () => p.onPatch(c.id, { archived: false }) },
                  "divider",
                  { label: "Delete permanently", danger: true, onClick: () => p.onDelete(c) },
                ]
              : [
                  { label: c.pinned ? "Unpin" : "Pin to top", onClick: () => p.onPatch(c.id, { pinned: !c.pinned }) },
                  { label: "Rename…", onClick: () => p.onRename(c) },
                  { label: "Move to project…", onClick: () => p.onMove(c) },
                  { label: "Export as Markdown", onClick: () => p.onExport(c) },
                  { label: "Archive", onClick: () => p.onPatch(c.id, { archived: true, pinned: false }) },
                  "divider",
                  { label: "Delete", danger: true, onClick: () => p.onDelete(c) },
                ]
          }
        />
      </div>
    );
  };

  return (
    <aside className={`sidebar${p.open ? "" : " collapsed"}`} aria-label="Sidebar">
      <div className="brand-row">
        <div className="brand-mark">K</div>
        {p.open && (
          <div className="brand-text">
            <strong>KoreAI</strong>
            <span className="brand-sub">AI workspace · v0.4</span>
          </div>
        )}
        <button className="icon-btn collapse-btn" onClick={p.onToggle} aria-label={p.open ? "Collapse sidebar" : "Expand sidebar"} title="Toggle sidebar (Ctrl+B)">
          {p.open ? "‹" : "›"}
        </button>
      </div>

      <button className="new-chat" onClick={p.onNewChat} title="New chat (Ctrl+Shift+O)">
        <span>＋</span>
        {p.open && (
          <>
            New chat <kbd>Ctrl ⇧ O</kbd>
          </>
        )}
      </button>

      <nav className="nav">
        {NAV.map(([id, label, icon]) => (
          <button key={id} className={`nav-item${p.tab === id ? " active" : ""}`} onClick={() => p.onTab(id)} title={label}>
            <span className="nav-icon">{icon}</span>
            {p.open && <span>{label}</span>}
            {p.open && id === "memory" && p.memoryCount > 0 && <em>{p.memoryCount}</em>}
            {p.open && id === "files" && p.fileCount > 0 && <em>{p.fileCount}</em>}
            {p.open && id === "projects" && p.projects.length > 0 && <em>{p.projects.length}</em>}
          </button>
        ))}
      </nav>

      {p.open && (
        <div className="chat-list-wrap">
          {project && (
            <div className="filter-chip" style={{ borderColor: project.color }}>
              <span style={{ color: project.color }}>●</span> {project.name}
              <button onClick={() => p.onProjectFilter(null)} aria-label="Clear project filter">
                ✕
              </button>
            </div>
          )}
          <div className="side-search">
            <span>⌕</span>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
          </div>
          <div className="chat-list">
            {pinned.length > 0 && <div className="section-label">Pinned</div>}
            {pinned.map(row)}
            <div className="section-label">{project ? "In this project" : "Recent"}</div>
            {recent.map(row)}
            {!recent.length && !pinned.length && <div className="side-empty">{search ? "No chats match." : "No chats yet."}</div>}
            {archived.length > 0 && (
              <>
                <button className="section-label archived-toggle" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived}>
                  {showArchived ? "▾" : "▸"} Archived ({archived.length})
                </button>
                {showArchived && archived.map(row)}
              </>
            )}
          </div>
        </div>
      )}

      <div className="sidebar-bottom">
        <button className={`status-pill s-${p.status.state}`} onClick={() => p.onTab("settings")} title={p.status.detail ?? p.status.label}>
          <span className="status-dot" />
          {p.open && <span>{p.status.label}</span>}
        </button>
        {p.open && (
          <div className="profile">
            <span className="avatar">{(p.displayName.trim()[0] ?? "Y").toUpperCase()}</span>
            <span>
              <strong>{p.displayName.trim() || "You"}</strong>
              <small>Stored in this browser</small>
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}
