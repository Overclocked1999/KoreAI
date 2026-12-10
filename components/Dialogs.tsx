"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { readAttachment } from "@/lib/client";
import { uid } from "@/lib/tree";
import { PROJECT_COLORS, type Attachment, type Chat, type Project } from "@/lib/types";
import { Icon, type IconName } from "./icons";
import { copyText, Dialog } from "./ui";

export function ProjectDialog({
  project,
  onSave,
  onDelete,
  onClose,
  onError,
}: {
  project: Project | null;
  onSave: (p: Project) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0]);
  const [instructions, setInstructions] = useState(project?.instructions ?? "");
  const [files, setFiles] = useState<Attachment[]>(project?.files ?? []);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const total = files.reduce((n, f) => n + f.data.length, 0);

  const save = () => {
    if (!name.trim()) return;
    onSave({ id: project?.id ?? uid(), name: name.trim(), color, instructions, files, createdAt: project?.createdAt ?? Date.now() });
  };

  return (
    <Dialog
      title={project ? "Edit project" : "New project"}
      onClose={onClose}
      footer={
        <>
          {project && onDelete && (
            confirm ? (
              <button className="btn danger" onClick={() => onDelete(project.id)}>
                Delete project, keep chats
              </button>
            ) : (
              <button className="btn ghost danger-text" onClick={() => setConfirm(true)}>
                Delete…
              </button>
            )
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!name.trim()}>
            {project ? "Save" : "Create project"}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="pname">Name</label>
        <input id="pname" value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: Thesis, dualstack-mcp, Job search" maxLength={60} />
      </div>
      <fieldset className="field">
        <legend>Color</legend>
        <div className="swatches">
          {PROJECT_COLORS.map((c) => (
            <button key={c} className={`swatch${c === color ? " on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={c === color} />
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="pinstr">Instructions</label>
        <p className="field-help">Every chat in this project follows these.</p>
        <textarea id="pinstr" rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Context, goals, tone, what to avoid…" />
      </div>
      <div className="field">
        <span className="field-title">Files</span>
        <p className="field-help">Text files every chat in this project can read ({Math.round(total / 1000)} of 50 KB used).</p>
        <div className="file-list">
          {files.map((f) => (
            <span key={f.id} className="file-chip">
              <Icon name="file" size={14} />
              {f.name}
              <button onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name}`}>
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
          <button className="btn" onClick={() => input.current?.click()}>
            <Icon name="plus" size={13} /> Add files
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={async (e) => {
              const list = [...(e.target.files ?? [])];
              e.target.value = "";
              let used = total;
              const added: Attachment[] = [];
              for (const f of list) {
                if (f.type.startsWith("image/")) {
                  onError(`${f.name}: project files must be text.`);
                  continue;
                }
                try {
                  const a = await readAttachment(f, uid());
                  if (used + a.data.length > 50_000) {
                    onError(`${f.name} doesn't fit: projects hold up to 50 KB of files.`);
                    continue;
                  }
                  used += a.data.length;
                  added.push(a);
                } catch (err) {
                  onError((err as Error).message);
                }
              }
              setFiles((l) => [...l, ...added]);
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}

export function RenameDialog({ title, onSave, onClose }: { title: string; onSave: (t: string) => void; onClose: () => void }) {
  const [v, setV] = useState(title);
  return (
    <Dialog
      title="Rename chat"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!v.trim()} onClick={() => onSave(v.trim())}>
            Save
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="rename">Title</label>
        <input id="rename" value={v} maxLength={120} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && v.trim() && onSave(v.trim())} />
      </div>
    </Dialog>
  );
}

export function MoveDialog({ chat, projects, onMove, onClose }: { chat: Chat; projects: Project[]; onMove: (projectId: string | undefined) => void; onClose: () => void }) {
  return (
    <Dialog title="Move to project" onClose={onClose}>
      <div className="pick-list">
        <button className={!chat.projectId ? "on" : ""} onClick={() => onMove(undefined)}>
          <span className="project-dot" style={{ background: "var(--line)" }} /> No project
        </button>
        {projects.map((p) => (
          <button key={p.id} className={chat.projectId === p.id ? "on" : ""} onClick={() => onMove(p.id)}>
            <span className="project-dot" style={{ background: p.color }} /> {p.name}
          </button>
        ))}
        {!projects.length && <p className="field-help">You have no projects yet. Create one from the sidebar.</p>}
      </div>
    </Dialog>
  );
}

export function ShareDialog({ url, images, onClose }: { url: string; images: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Share a read-only link" onClose={onClose}>
      <p className="field-help">
        The whole conversation is packed into the link itself, so nothing is uploaded. Anyone with the link can read it.
        {images ? " Images are left out." : ""}
      </p>
      <div className="key-input">
        <label htmlFor="share-url" className="sr-only">
          Link
        </label>
        <input id="share-url" readOnly value={url} onFocus={(e) => e.target.select()} />
        <button
          className="btn primary"
          onClick={async () => {
            if (await copyText(url)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {url.length > 30_000 && <p className="field-status bad">This is a long chat, so the link is very long. Some apps may cut it off.</p>}
    </Dialog>
  );
}

export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <Dialog title="Image" onClose={onClose} wide>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Attached" className="image-full" />
    </Dialog>
  );
}

export type Command = { id: string; label: string; hint?: string; icon: IconName; run: () => void };

export function CommandPalette({ commands, chats, onOpenChat, onClose }: { commands: Command[]; chats: Chat[]; onOpenChat: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const cmds = commands.filter((c) => !needle || c.label.toLowerCase().includes(needle));
    const cs = chats
      .filter((c) => Object.keys(c.messages).length && (!needle || c.title.toLowerCase().includes(needle)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, needle ? 12 : 6)
      .map<Command>((c) => ({ id: `chat-${c.id}`, label: c.title, hint: "Chat", icon: "chevronRight", run: () => onOpenChat(c.id) }));
    return [...cmds, ...cs];
  }, [q, commands, chats, onOpenChat]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }, [i]);

  const run = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <Dialog title="Command palette" onClose={onClose}>
      <label className="palette-search">
        <Icon name="search" />
        <span className="sr-only">Search commands and chats</span>
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          placeholder="Type a command or a chat title"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((v) => Math.min(items.length - 1, v + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((v) => Math.max(0, v - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(items[i]);
            }
          }}
        />
      </label>
      <div className="palette-list" ref={listRef} role="listbox" aria-label="Results">
        {items.map((c, n) => (
          <button key={c.id} data-i={n} role="option" aria-selected={n === i} className={n === i ? "on" : ""} onMouseEnter={() => setI(n)} onClick={() => run(c)}>
            <Icon name={c.icon} />
            <span className="palette-label">{c.label}</span>
            {c.hint && <span className="muted small">{c.hint}</span>}
          </button>
        ))}
        {!items.length && <p className="field-help">Nothing matches.</p>}
      </div>
    </Dialog>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["Ctrl K", "Command palette"],
    ["Ctrl Shift O", "New chat"],
    ["Ctrl Shift S", "Show or hide the sidebar"],
    ["Ctrl /", "Focus the message box"],
    ["Esc", "Stop the answer, close panels"],
    ["Enter", "Send (Shift Enter for a new line)"],
  ];
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <table className="shortcuts">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td>
                {k.split(" ").map((x) => (
                  <kbd key={x}>{x}</kbd>
                ))}
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
