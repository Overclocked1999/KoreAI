"use client";

import { useRef, useState } from "react";
import { Dialog, Toggle, copyText, downloadText, timeAgo } from "./ui";
import { formatBytes } from "@/lib/files";
import { PROJECT_COLORS, type Chat, type FileItem, type Memory, type ModelTier, type Project, type Settings } from "@/lib/types";

/* ───────────────────────── Memory ───────────────────────── */

export function MemoryPanel({ memories, enabled, onAdd, onRemove, onEdit, onToggle }: { memories: Memory[]; enabled: boolean; onAdd: (t: string) => void; onRemove: (id: string) => void; onEdit: (id: string, text: string) => void; onToggle: (v: boolean) => void }) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const add = () => {
    if (draft.trim()) {
      onAdd(draft);
      setDraft("");
    }
  };
  return (
    <div className="page-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Persistent context</span>
          <h2>Memory</h2>
          <p>Facts and preferences sent with every conversation, so you don&apos;t repeat yourself.</p>
        </div>
        <label className="inline-toggle">
          <Toggle checked={enabled} onChange={onToggle} label="Use memory in chats" />
          {enabled ? "In use" : "Paused"}
        </label>
      </div>
      <div className="add-row">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="e.g. I write Rust and prefer explicit error handling" aria-label="New memory" maxLength={500} />
        <button className="primary-btn" onClick={add} disabled={!draft.trim()}>
          Save memory
        </button>
      </div>
      <div className="memory-grid">
        {memories.map((m) => (
          <div className="memory-card" key={m.id}>
            {editing === m.id ? (
              <>
                <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} aria-label="Edit memory" autoFocus />
                <div className="card-actions">
                  <button onClick={() => setEditing(null)}>Cancel</button>
                  <button
                    className="primary-btn"
                    onClick={() => {
                      if (editText.trim()) onEdit(m.id, editText.trim());
                      setEditing(null);
                    }}
                  >
                    Save
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>{m.text}</p>
                <div className="card-foot">
                  <small>{timeAgo(m.createdAt)}</small>
                  <span>
                    <button onClick={() => { setEditing(m.id); setEditText(m.text); }}>Edit</button>
                    <button className="danger-link" onClick={() => onRemove(m.id)}>Delete</button>
                  </span>
                </div>
              </>
            )}
          </div>
        ))}
        {!memories.length && <div className="empty-card">No memories yet. Add one here, or use ◇ Remember on any of your messages.</div>}
      </div>
    </div>
  );
}

/* ───────────────────────── Projects ───────────────────────── */

export function ProjectEditor({ project, onSave, onClose }: { project?: Project; onSave: (p: Omit<Project, "id" | "createdAt"> & { id?: string }) => void; onClose: () => void }) {
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [instructions, setInstructions] = useState(project?.instructions ?? "");
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0]);
  const save = () => {
    if (!name.trim()) return;
    onSave({ id: project?.id, name: name.trim(), description: description.trim(), instructions, color });
    onClose();
  };
  return (
    <Dialog
      title={project ? "Edit project" : "New project"}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary-btn" onClick={save} disabled={!name.trim()}>
            {project ? "Save" : "Create project"}
          </button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. HOLY OMEGA" />
      </label>
      <label className="field">
        <span>Description</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={140} placeholder="One line about the project" />
      </label>
      <label className="field">
        <span>Instructions for KoreAI</span>
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={5} maxLength={4000} placeholder="Sent with every chat in this project. e.g. C++23, MSVC, prefer std::expected over exceptions." />
      </label>
      <div className="field">
        <span>Colour</span>
        <div className="swatches">
          {PROJECT_COLORS.map((c) => (
            <button key={c} className={`swatch${c === color ? " on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function ProjectsPanel({ projects, chats, onNew, onEdit, onDelete, onOpen, onNewChatIn }: { projects: Project[]; chats: Chat[]; onNew: () => void; onEdit: (p: Project) => void; onDelete: (p: Project) => void; onOpen: (p: Project) => void; onNewChatIn: (p: Project) => void }) {
  return (
    <div className="page-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Workspace organisation</span>
          <h2>Projects</h2>
          <p>Group chats around a codebase or idea, with instructions KoreAI follows in every chat inside it.</p>
        </div>
        <button className="primary-btn" onClick={onNew}>
          ＋ New project
        </button>
      </div>
      <div className="project-grid">
        {projects.map((p) => {
          const list = chats.filter((c) => c.projectId === p.id && c.messages.length);
          const last = list.reduce((a, c) => Math.max(a, c.updatedAt), 0);
          return (
            <div className="project-card" key={p.id} style={{ ["--pc" as string]: p.color }}>
              <button className="project-main" onClick={() => onOpen(p)}>
                <div className="project-icon">▦</div>
                <div>
                  <strong>{p.name}</strong>
                  <p>{p.description || "No description"}</p>
                  <small>
                    {list.length} chat{list.length === 1 ? "" : "s"}
                    {p.instructions.trim() ? " · custom instructions" : ""}
                    {last ? ` · active ${timeAgo(last)}` : ""}
                  </small>
                </div>
              </button>
              <div className="card-actions">
                <button onClick={() => onNewChatIn(p)}>＋ Chat</button>
                <button onClick={() => onEdit(p)}>Edit</button>
                <button className="danger-link" onClick={() => onDelete(p)}>Delete</button>
              </div>
            </div>
          );
        })}
        {!projects.length && <div className="empty-card">Create a project for a codebase, game, website or long-running idea.</div>}
      </div>
    </div>
  );
}

/* ───────────────────────── Files ───────────────────────── */

export function FilesPanel({ files, chats, pendingIds, onUpload, onAttach, onDelete }: { files: FileItem[]; chats: Chat[]; pendingIds: string[]; onUpload: (f: FileList) => void; onAttach: (f: FileItem) => void; onDelete: (f: FileItem) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<FileItem | null>(null);
  const total = files.reduce((a, f) => a + f.size, 0);
  const usedIn = (id: string) => chats.filter((c) => c.messages.some((m) => m.attachments?.includes(id))).length;

  return (
    <div className="page-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Workspace files</span>
          <h2>Files</h2>
          <p>Text and code files you&apos;ve attached or uploaded. Attach any of them to your next message.</p>
        </div>
        <button className="primary-btn" onClick={() => input.current?.click()}>
          ＋ Upload files
        </button>
        <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) onUpload(e.target.files); e.target.value = ""; }} />
      </div>
      {files.length ? (
        <>
          <div className="files-summary">
            {files.length} file{files.length === 1 ? "" : "s"} · {formatBytes(total)}
          </div>
          <div className="file-table" role="table">
            {files.map((f) => {
              const n = usedIn(f.id);
              const pending = pendingIds.includes(f.id);
              return (
                <div className="file-row" role="row" key={f.id}>
                  <button className="file-name" onClick={() => setPreview(f)} title="Preview">
                    <span className="file-ico">▤</span>
                    <span>
                      <strong>{f.name}</strong>
                      <small>
                        {formatBytes(f.size)} · {timeAgo(f.createdAt)} · {n ? `used in ${n} chat${n === 1 ? "" : "s"}` : "not used yet"}
                      </small>
                    </span>
                  </button>
                  <div className="file-actions">
                    <button onClick={() => onAttach(f)} disabled={pending}>{pending ? "Attached" : "Attach"}</button>
                    <button onClick={() => downloadText(f.name, f.content)}>Download</button>
                    <button className="danger-link" onClick={() => onDelete(f)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <button className="artifact-empty" onClick={() => input.current?.click()}>
          <div>▤</div>
          <strong>No files yet</strong>
          <span>Upload source files here, or drop them onto the message box. Max 200 KB each.</span>
        </button>
      )}
      {preview && (
        <Dialog
          title={preview.name}
          onClose={() => setPreview(null)}
          footer={
            <>
              <button onClick={() => copyText(preview.content)}>Copy</button>
              <button className="primary-btn" onClick={() => { onAttach(preview); setPreview(null); }}>Attach to chat</button>
            </>
          }
        >
          <pre className="file-preview">{preview.content}</pre>
        </Dialog>
      )}
    </div>
  );
}

/* ───────────────────────── Settings ───────────────────────── */

type ServerInfo = { serverKey: boolean; rateLimit: { limit: number; windowSeconds: number }; version: string } | null;

export function SettingsPanel({ settings, onChange, server, remaining, storageBytes, counts, onTestKey, onExport, onImport, onClearAll }: {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
  server: ServerInfo;
  remaining: number | null;
  storageBytes: number;
  counts: { chats: number; memories: number; projects: number; files: number };
  onTestKey: (key: string) => Promise<string>;
  onExport: () => void;
  onImport: (f: File) => void;
  onClearAll: () => void;
}) {
  const [keyDraft, setKeyDraft] = useState(settings.apiKey);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const quota = 5 * 1024 * 1024;
  const keyDirty = keyDraft.trim() !== settings.apiKey;

  return (
    <div className="page-panel settings-page">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Preferences</span>
          <h2>Settings</h2>
          <p>Everything here is stored in this browser only.</p>
        </div>
      </div>

      <section className="settings-section">
        <h3>API key</h3>
        <p className="section-help">
          {settings.apiKey
            ? "KoreAI is using your own NVIDIA key, with no demo limit. It is sent with each request and never stored on the server."
            : server?.serverKey
              ? `You're on the shared demo key: ${server.rateLimit.limit} messages per ${Math.round(server.rateLimit.windowSeconds / 60)} minutes${remaining !== null ? ` (${remaining} left)` : ""}. Add your own free key for unlimited use.`
              : "This server has no key configured. Add your own NVIDIA key to start chatting."}
        </p>
        <div className="key-row">
          <input type={showKey ? "text" : "password"} value={keyDraft} onChange={(e) => { setKeyDraft(e.target.value); setTestResult(""); }} placeholder="nvapi-…" aria-label="NVIDIA API key" autoComplete="off" spellCheck={false} />
          <button onClick={() => setShowKey((v) => !v)}>{showKey ? "Hide" : "Show"}</button>
          <button
            disabled={!keyDraft.trim() || testing}
            onClick={async () => {
              setTesting(true);
              setTestResult(await onTestKey(keyDraft.trim()));
              setTesting(false);
            }}
          >
            {testing ? "Testing…" : "Test"}
          </button>
          <button className="primary-btn" disabled={!keyDirty} onClick={() => onChange({ apiKey: keyDraft.trim() })}>
            Save
          </button>
        </div>
        {testResult && <p className={`test-result${testResult.startsWith("✓") ? " ok" : ""}`}>{testResult}</p>}
        <p className="section-help small">
          Get a free key at <a href="https://build.nvidia.com" target="_blank" rel="noopener noreferrer">build.nvidia.com</a>.
          {settings.apiKey && (
            <>
              {" "}
              <button className="link-btn" onClick={() => { setKeyDraft(""); onChange({ apiKey: "" }); }}>Remove my key</button>
            </>
          )}
        </p>
      </section>

      <section className="settings-section">
        <h3>Models</h3>
        <div className="setting-line">
          <span><strong>Default tier for new chats</strong><small>Auto picks Light, Medium or Heavy from each message.</small></span>
          <select value={settings.defaultTier} onChange={(e) => onChange({ defaultTier: e.target.value as ModelTier })} aria-label="Default tier">
            <option value="auto">Auto</option>
            <option value="light">Light</option>
            <option value="medium">Medium</option>
            <option value="heavy">Heavy</option>
          </select>
        </div>
        <div className="setting-line">
          <span><strong>Thinking mode</strong><small>Ask reasoning models to think before answering (Medium and Heavy only). Slower, often better.</small></span>
          <Toggle checked={settings.thinking} onChange={(v) => onChange({ thinking: v })} label="Thinking mode" />
        </div>
        <div className="setting-line">
          <span><strong>Show reasoning</strong><small>Display the model&apos;s reasoning in a collapsible panel when it sends one.</small></span>
          <Toggle checked={settings.showReasoning} onChange={(v) => onChange({ showReasoning: v })} label="Show reasoning" />
        </div>
        <div className="setting-line">
          <span><strong>Temperature</strong><small>{settings.temperature === null ? "Tier default (0.3 / 0.6 / 0.55)" : `${settings.temperature.toFixed(2)}: lower is more focused, higher more creative`}</small></span>
          <span className="temp-ctl">
            <input type="range" min={0} max={1.5} step={0.05} value={settings.temperature ?? 0.6} onChange={(e) => onChange({ temperature: Number(e.target.value) })} aria-label="Temperature" disabled={settings.temperature === null} />
            <label className="inline-toggle small">
              <input type="checkbox" checked={settings.temperature === null} onChange={(e) => onChange({ temperature: e.target.checked ? null : 0.6 })} />
              Auto
            </label>
          </span>
        </div>
      </section>

      <section className="settings-section">
        <h3>Interface</h3>
        <div className="setting-line">
          <span><strong>Your name</strong><small>Shown in the sidebar and given to KoreAI.</small></span>
          <input className="short-input" value={settings.displayName} onChange={(e) => onChange({ displayName: e.target.value.slice(0, 40) })} placeholder="Optional" aria-label="Your name" />
        </div>
        <div className="setting-line">
          <span><strong>Send messages with</strong><small>The other combination inserts a new line.</small></span>
          <select value={settings.sendWith} onChange={(e) => onChange({ sendWith: e.target.value as Settings["sendWith"] })} aria-label="Send key">
            <option value="enter">Enter</option>
            <option value="ctrl-enter">Ctrl + Enter</option>
          </select>
        </div>
        <div className="shortcut-grid">
          {[["Ctrl K", "Command palette"], ["Ctrl ⇧ O", "New chat"], ["Ctrl B", "Toggle sidebar"], ["Ctrl ⇧ ;", "Copy last reply"], ["Esc", "Stop generating"]].map(([k, v]) => (
            <div key={k}><kbd>{k}</kbd><span>{v}</span></div>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h3>Data</h3>
        <p className="section-help">
          {counts.chats} chats · {counts.projects} projects · {counts.memories} memories · {counts.files} files
        </p>
        <div className="storage-bar" title={`${formatBytes(storageBytes)} of about ${formatBytes(quota)}`}>
          <span style={{ width: `${Math.min(100, (storageBytes / quota) * 100)}%` }} />
        </div>
        <p className="section-help small">{formatBytes(storageBytes)} of about {formatBytes(quota)} browser storage used.</p>
        <div className="button-row">
          <button onClick={onExport}>Export backup (.json)</button>
          <button onClick={() => importRef.current?.click()}>Import backup…</button>
          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ""; }} />
          <button className="danger-btn" onClick={onClearAll}>Delete everything…</button>
        </div>
        <p className="section-help small">Backups never include your API key.</p>
      </section>

      <p className="version-line">KoreAI {server?.version ? `v${server.version}` : ""} · open source</p>
    </div>
  );
}
