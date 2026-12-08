"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandPalette, type Command } from "@/components/CommandPalette";
import { Composer, type Mode } from "@/components/Composer";
import { MessageItem } from "@/components/MessageItem";
import { FilesPanel, MemoryPanel, ProjectEditor, ProjectsPanel, SettingsPanel } from "@/components/Panels";
import { Sidebar, type Status } from "@/components/Sidebar";
import { Dialog, LoadingShell, copyText, downloadText, slug } from "@/components/ui";
import { buildApiMessages, buildSystemPrompt, ChatError, streamChat, titleFrom } from "@/lib/client";
import { MAX_ATTACH_PER_MESSAGE, readTextFile } from "@/lib/files";
import { emptyWorkspace, exportWorkspace, importWorkspace, uid } from "@/lib/storage";
import type { Chat, FileItem, Message, ModelTier, Project, Tab } from "@/lib/types";
import { useWorkspace } from "@/lib/useWorkspace";

type ServerInfo = { serverKey: boolean; rateLimit: { limit: number; windowSeconds: number }; version: string };
type Confirm = { title: string; body: string; label: string; danger?: boolean; run: () => void };

const TIERS: { id: ModelTier; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Picks a tier for each message" },
  { id: "light", label: "Light", hint: "Fast answers to everyday questions" },
  { id: "medium", label: "Medium", hint: "Coding and normal reasoning" },
  { id: "heavy", label: "Heavy", hint: "Deep reasoning and large tasks" },
];

const STARTERS: [string, Mode, string][] = [
  ["Build", "build", "Build a REST API in Go with JWT auth and Postgres, with tests"],
  ["Debug", "chat", "Explain this error and find the root cause:\n\n"],
  ["Review", "review", "Review this code for bugs, security issues and performance:\n\n"],
  ["Explain", "chat", "Explain how TLS 1.3 mutual authentication works, step by step"],
];

export default function App() {
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const { ws, bytes, update, updateChat, updateMessage, createChat, deleteChat, setSettings, addFiles, saveProject } = useWorkspace(notify);
  const wsRef = useRef(ws);
  useEffect(() => {
    wsRef.current = ws;
  }, [ws]);

  const [tab, setTab] = useState<Tab>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 860);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [pending, setPending] = useState<string[]>([]);
  const [streaming, setStreaming] = useState<{ chatId: string; msgId: string } | null>(null);
  const [server, setServer] = useState<ServerInfo | null>(null);
  const [serverDown, setServerDown] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [renaming, setRenaming] = useState<Chat | null>(null);
  const [renameText, setRenameText] = useState("");
  const [moving, setMoving] = useState<Chat | null>(null);
  const [editingProject, setEditingProject] = useState<Project | "new" | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const active = ws.chats.find((c) => c.id === ws.activeId) ?? ws.chats[0];
  const fileMap = useMemo(() => new Map(ws.files.map((f) => [f.id, f])), [ws.files]);
  const pendingFiles = pending.map((id) => fileMap.get(id)).filter((f): f is FileItem => !!f);
  const activeProject = ws.projects.find((p) => p.id === active?.projectId);
  const busy = streaming !== null;

  /* ── server status ─────────────────────────────────────────── */
  useEffect(() => {
    fetch("/api/status")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: ServerInfo) => setServer(d))
      .catch(() => setServerDown(true));
  }, []);

  const status: Status = useMemo(() => {
    if (serverDown) return { state: "offline", label: "Server unreachable" };
    if (!server) return { state: "checking", label: "Connecting…" };
    if (lastError === "bad_key") return { state: "error", label: "API key rejected", detail: "Check your key in Settings" };
    if (lastError === "network") return { state: "offline", label: "Connection lost" };
    if (ws.settings.apiKey) return { state: "ready", label: "Your NVIDIA key" };
    if (!server.serverKey) return { state: "nokey", label: "Add an API key", detail: "Open Settings → API key" };
    if (lastError === "rate_limited" || remaining === 0) return { state: "error", label: "Demo limit reached", detail: "Add your own key for unlimited use" };
    return { state: "ready", label: remaining !== null ? `Demo key · ${remaining} left` : "Demo key", detail: `${server.rateLimit.limit} messages per ${Math.round(server.rateLimit.windowSeconds / 60)} min` };
  }, [server, serverDown, lastError, ws.settings.apiKey, remaining]);

  /* ── scrolling ─────────────────────────────────────────────── */
  const lastMsg = active?.messages[active.messages.length - 1];
  const lastLen = (lastMsg?.content.length ?? 0) + (lastMsg?.reasoning?.length ?? 0);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [active?.id, active?.messages.length, lastLen]);

  useEffect(() => {
    stickRef.current = true;
  }, [active?.id]);

  /* ── reply engine ──────────────────────────────────────────── */
  const runReply = useCallback(
    async (chatId: string, history: Message[], assistantId: string, tier: ModelTier, replyMode: Mode) => {
      const w = wsRef.current;
      const chat = w.chats.find((c) => c.id === chatId);
      const project = w.projects.find((p) => p.id === chat?.projectId);
      const system = buildSystemPrompt({ mode: replyMode, memories: w.memories, project, settings: w.settings });
      const apiMessages = buildApiMessages(system, history, w.files);

      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming({ chatId, msgId: assistantId });
      stickRef.current = true;

      let latest = { text: "", reasoning: "" };
      let frame = 0;
      const paint = () => {
        frame = 0;
        const { text, reasoning } = latest;
        updateMessage(chatId, assistantId, (m) => ({ ...m, content: text, reasoning: reasoning || undefined }));
      };

      try {
        const result = await streamChat(
          { messages: apiMessages, tier, thinking: w.settings.thinking, temperature: w.settings.temperature ?? undefined },
          {
            apiKey: w.settings.apiKey,
            signal: controller.signal,
            onMeta: (meta, left) => {
              if (left !== undefined) setRemaining(left);
              setLastError(null);
              updateMessage(chatId, assistantId, (m) => ({ ...m, meta }));
            },
            onDelta: (text, reasoning) => {
              latest = { text, reasoning };
              if (!frame) frame = requestAnimationFrame(paint);
            },
          },
        );
        if (frame) cancelAnimationFrame(frame);
        updateMessage(chatId, assistantId, (m) => ({ ...m, content: result.text, reasoning: result.reasoning || undefined, meta: result.meta }));
      } catch (err) {
        if (frame) cancelAnimationFrame(frame);
        if ((err as Error).name === "AbortError") {
          if (latest.text || latest.reasoning) {
            updateMessage(chatId, assistantId, (m) => ({ ...m, content: latest.text, reasoning: latest.reasoning || undefined, stopped: true }));
          } else {
            updateChat(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== assistantId) }));
          }
        } else {
          const e = err instanceof ChatError ? err : new ChatError(String((err as Error)?.message ?? err));
          setLastError(e.code);
          if (e.code === "rate_limited") setRemaining(0);
          updateMessage(chatId, assistantId, (m) => ({ ...m, content: e.message, reasoning: undefined, error: true }));
        }
      } finally {
        abortRef.current = null;
        setStreaming(null);
        updateChat(chatId, (c) => ({ ...c, updatedAt: Date.now() }));
      }
    },
    [updateChat, updateMessage],
  );

  const send = useCallback(() => {
    const text = input.trim();
    if ((!text && !pending.length) || busy || !active) return;
    const userMsg: Message = { id: uid(), role: "user", content: text, createdAt: Date.now(), attachments: pending.length ? [...pending] : undefined };
    const assistant: Message = { id: uid(), role: "assistant", content: "", createdAt: Date.now() };
    const history = [...active.messages.filter((m) => !m.error), userMsg];
    const firstName = pendingFiles[0]?.name;
    updateChat(active.id, (c) => ({
      ...c,
      title: c.messages.length === 0 && c.title === "New conversation" ? titleFrom(text || `Files: ${firstName ?? "attachment"}`) : c.title,
      updatedAt: Date.now(),
      messages: [...c.messages.filter((m) => !m.error), userMsg, assistant],
    }));
    setInput("");
    setPending([]);
    void runReply(active.id, history, assistant.id, active.model, mode);
  }, [input, pending, pendingFiles, busy, active, updateChat, runReply, mode]);

  const regenerate = useCallback(() => {
    if (busy || !active) return;
    const msgs = active.messages;
    let end = msgs.length;
    while (end > 0 && msgs[end - 1].role === "assistant") end--;
    const history = msgs.slice(0, end).filter((m) => !m.error);
    if (!history.some((m) => m.role === "user")) return;
    const assistant: Message = { id: uid(), role: "assistant", content: "", createdAt: Date.now() };
    updateChat(active.id, (c) => ({ ...c, messages: [...c.messages.slice(0, end), assistant] }));
    void runReply(active.id, history, assistant.id, active.model, mode);
  }, [busy, active, updateChat, runReply, mode]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  /* ── files ─────────────────────────────────────────────────── */
  const ingest = useCallback(
    async (list: FileList | File[], attach: boolean) => {
      const results = await Promise.all([...list].map(readTextFile));
      const good = results.filter((r): r is Extract<typeof r, { ok: true }> => r.ok);
      const bad = results.filter((r): r is Extract<typeof r, { ok: false }> => !r.ok);
      if (bad.length) notify(bad.length === 1 ? bad[0].error : `${bad.length} files skipped (not text, or over 200 KB).`);
      if (!good.length) return;
      const created = addFiles(good.map(({ name, size, content }) => ({ name, size, content })));
      if (attach) {
        setPending((p) => {
          const next = [...p, ...created.map((f) => f.id)].slice(0, MAX_ATTACH_PER_MESSAGE);
          if (p.length + created.length > MAX_ATTACH_PER_MESSAGE) notify(`Up to ${MAX_ATTACH_PER_MESSAGE} files per message.`);
          return next;
        });
      } else if (!bad.length) {
        notify(`${good.length} file${good.length === 1 ? "" : "s"} uploaded`);
      }
    },
    [addFiles, notify],
  );

  /* ── chat actions ──────────────────────────────────────────── */
  const openChat = useCallback(
    (id: string) => {
      update((w) => ({ ...w, activeId: id }));
      setTab("chat");
      if (window.innerWidth < 860) setSidebarOpen(false);
      setFocusSignal((n) => n + 1);
    },
    [update],
  );

  const newChatAction = useCallback(() => {
    createChat(projectFilter ?? undefined);
    setTab("chat");
    setInput("");
    setPending([]);
    setMode("chat");
    setFocusSignal((n) => n + 1);
  }, [createChat, projectFilter]);

  const exportChat = useCallback((c: Chat) => {
    const body = c.messages
      .filter((m) => !m.error)
      .map((m) => `## ${m.role === "user" ? "You" : `KoreAI${m.meta?.model ? ` (${m.meta.model})` : ""}`}\n\n${m.content}`)
      .join("\n\n");
    downloadText(`${slug(c.title)}.md`, `# ${c.title}\n\n${body}\n`, "text/markdown");
    notify("Chat exported");
  }, [notify]);

  const askDeleteChat = useCallback(
    (c: Chat) =>
      setConfirm({
        title: "Delete conversation?",
        body: `"${c.title}" will be removed permanently.`,
        label: "Delete",
        danger: true,
        run: () => {
          if (streaming?.chatId === c.id) abortRef.current?.abort();
          deleteChat(c.id);
          notify("Conversation deleted");
        },
      }),
    [deleteChat, notify, streaming],
  );

  const remember = useCallback(
    (text: string) => {
      const clean = text.trim().slice(0, 500);
      if (!clean) return;
      update((w) => ({ ...w, memories: [{ id: uid(), text: clean, createdAt: Date.now() }, ...w.memories] }));
      notify("Saved to memory");
    },
    [update, notify],
  );

  const copyLastReply = useCallback(async () => {
    const last = [...(active?.messages ?? [])].reverse().find((m) => m.role === "assistant" && !m.error && m.content);
    if (last && (await copyText(last.content))) notify("Last reply copied");
  }, [active, notify]);

  /* ── keyboard shortcuts ────────────────────────────────────── */
  const overlayOpen = paletteOpen || !!renaming || !!moving || !!editingProject || !!confirm;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChatAction();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (mod && e.shiftKey && (e.key === ";" || e.key === ":")) {
        e.preventDefault();
        void copyLastReply();
      } else if (e.key === "Escape" && busy && !overlayOpen) {
        stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChatAction, copyLastReply, busy, overlayOpen, stop]);

  const commands: Command[] = useMemo(
    () => [
      { id: "new", label: "New chat", hint: "Ctrl ⇧ O", group: "Actions", run: newChatAction },
      { id: "settings", label: "Open settings", group: "Actions", run: () => setTab("settings") },
      { id: "key", label: "Set API key", group: "Actions", run: () => setTab("settings") },
      { id: "files", label: "Open files", group: "Actions", run: () => setTab("files") },
      { id: "memory", label: "Open memory", group: "Actions", run: () => setTab("memory") },
      { id: "project", label: "New project", group: "Actions", run: () => setEditingProject("new") },
      { id: "sidebar", label: "Toggle sidebar", hint: "Ctrl B", group: "Actions", run: () => setSidebarOpen((v) => !v) },
      { id: "export", label: "Export current chat as Markdown", group: "Actions", run: () => active && exportChat(active) },
      { id: "copy", label: "Copy last reply", hint: "Ctrl ⇧ ;", group: "Actions", run: () => void copyLastReply() },
      ...TIERS.map((t) => ({ id: `tier-${t.id}`, label: `Use ${t.label} tier in this chat`, group: "Model", run: () => active && updateChat(active.id, (c) => ({ ...c, model: t.id })) })),
      ...ws.projects.map((p) => ({ id: `proj-${p.id}`, label: `Show project: ${p.name}`, group: "Projects", run: () => { setProjectFilter(p.id); setTab("chat"); setSidebarOpen(true); } })),
    ],
    [newChatAction, active, exportChat, copyLastReply, updateChat, ws.projects],
  );

  /* ── settings actions ──────────────────────────────────────── */
  const testKey = useCallback(async (key: string) => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 30_000);
      const r = await streamChat(
        { messages: [{ role: "user", content: "Reply with the single word OK." }], tier: "light", thinking: false },
        { apiKey: key, signal: ctl.signal, onMeta: () => {}, onDelta: () => {} },
      );
      clearTimeout(t);
      return `✓ Key works. ${r.meta.model ?? "A model"} answered in ${((r.meta.totalMs ?? 0) / 1000).toFixed(1)}s.`;
    } catch (err) {
      return `✕ ${(err as Error).name === "AbortError" ? "No answer within 30 seconds." : (err as Error).message}`;
    }
  }, []);

  const doImport = useCallback(
    async (f: File) => {
      try {
        const next = importWorkspace(await f.text(), wsRef.current);
        setConfirm({
          title: "Replace this workspace?",
          body: `The backup has ${next.chats.length} chats, ${next.projects.length} projects, ${next.memories.length} memories and ${next.files.length} files. Everything currently in this browser will be replaced.`,
          label: "Import",
          run: () => {
            update(() => next);
            setProjectFilter(null);
            setPending([]);
            notify("Backup imported");
          },
        });
      } catch (err) {
        notify((err as Error).message || "Couldn't read that file.");
      }
    },
    [update, notify],
  );

  if (!active) return <LoadingShell />;

  const tierInfo = TIERS.find((t) => t.id === active.model) ?? TIERS[0];
  const lastReplyMeta = [...active.messages].reverse().find((m) => m.role === "assistant" && m.meta)?.meta;
  const isStreamingHere = streaming?.chatId === active.id;
  const userInitial = (ws.settings.displayName.trim()[0] ?? "Y").toUpperCase();

  return (
    <main className="app-shell">
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}
      <Sidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((v) => !v)}
        tab={tab}
        onTab={(t) => { setTab(t); if (window.innerWidth < 860) setSidebarOpen(false); }}
        chats={ws.chats}
        projects={ws.projects}
        activeId={active.id}
        projectFilter={projectFilter}
        onProjectFilter={setProjectFilter}
        memoryCount={ws.memories.length}
        fileCount={ws.files.length}
        streamingChatId={streaming?.chatId ?? null}
        status={status}
        displayName={ws.settings.displayName}
        onNewChat={newChatAction}
        onOpenChat={openChat}
        onRename={(c) => { setRenaming(c); setRenameText(c.title); }}
        onMove={setMoving}
        onPatch={(id, patch) => updateChat(id, (c) => ({ ...c, ...patch }))}
        onDelete={askDeleteChat}
        onExport={exportChat}
      />

      <section className="workspace">
        <header className="topbar">
          <div className="crumbs">
            <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar">
              ☰
            </button>
            {tab === "chat" ? (
              <>
                {activeProject && (
                  <button className="crumb-project" style={{ color: activeProject.color }} onClick={() => setProjectFilter(activeProject.id)} title="Show this project's chats">
                    {activeProject.name}
                  </button>
                )}
                {activeProject && <span className="crumb-sep">/</span>}
                <strong className="crumb-title">{active.title}</strong>
              </>
            ) : (
              <strong>{tab[0].toUpperCase() + tab.slice(1)}</strong>
            )}
          </div>
          <div className="top-actions">
            {tab === "chat" && (
              <label className="tier-select" title={tierInfo.hint}>
                <span className="sr-only">Model tier</span>
                <select value={active.model} onChange={(e) => updateChat(active.id, (c) => ({ ...c, model: e.target.value as ModelTier }))} aria-label="Model tier">
                  {TIERS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {tab === "chat" && (
              <button className={`icon-btn${inspectorOpen ? " on" : ""}`} onClick={() => setInspectorOpen((v) => !v)} title="Chat details" aria-label="Toggle chat details">
                ▤
              </button>
            )}
            <button className="icon-btn" onClick={() => setPaletteOpen(true)} title="Commands (Ctrl+K)" aria-label="Open command palette">
              ⌘
            </button>
          </div>
        </header>

        {tab === "chat" && (
          <div className="chat-layout">
            <div className="conversation">
              <div
                ref={scrollRef}
                className="messages"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                }}
              >
                {active.messages.length === 0 ? (
                  <div className="welcome">
                    <div className="welcome-k">K</div>
                    <h2>What are you working on?</h2>
                    <p>Code, debug, review or research. KoreAI routes each message to the right model.</p>
                    {status.state === "nokey" && (
                      <button className="notice" onClick={() => setTab("settings")}>
                        This server has no API key. Add your free NVIDIA key in Settings to start →
                      </button>
                    )}
                    <div className="starter-grid">
                      {STARTERS.map(([label, m, prompt]) => (
                        <button key={label} onClick={() => { setMode(m); setInput(prompt); setFocusSignal((n) => n + 1); }}>
                          <strong>{label}</strong>
                          <span>{prompt.trim()}</span>
                          <i>↗</i>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="message-list">
                    {active.messages.map((m, i) => (
                      <MessageItem
                        key={m.id}
                        message={m}
                        streaming={isStreamingHere && streaming?.msgId === m.id}
                        isLast={i === active.messages.length - 1}
                        userInitial={userInitial}
                        showReasoning={ws.settings.showReasoning}
                        files={fileMap}
                        onRegenerate={!busy && i === active.messages.length - 1 && m.role === "assistant" ? regenerate : undefined}
                        onRemember={m.role === "user" ? remember : undefined}
                        onOpenSettings={() => setTab("settings")}
                      />
                    ))}
                  </div>
                )}
              </div>

              <Composer
                value={input}
                onChange={setInput}
                mode={mode}
                onMode={setMode}
                attachments={pendingFiles}
                onRemoveAttachment={(id) => setPending((p) => p.filter((x) => x !== id))}
                onPickFiles={(f) => void ingest(f, true)}
                onSend={send}
                onStop={stop}
                busy={busy}
                sendWith={ws.settings.sendWith}
                focusSignal={focusSignal}
              />
            </div>

            {inspectorOpen && (
              <aside className="inspector" aria-label="Chat details">
                <div className="inspector-head">
                  <strong>Chat details</strong>
                  <button className="icon-btn" onClick={() => setInspectorOpen(false)} aria-label="Close details">
                    ✕
                  </button>
                </div>
                <div className="context-card">
                  <span>Tier</span>
                  <strong>{tierInfo.label}</strong>
                  <small>{tierInfo.hint}</small>
                </div>
                {lastReplyMeta?.model && (
                  <div className="context-card">
                    <span>Last model</span>
                    <strong className="mono">{lastReplyMeta.model}</strong>
                    <small>
                      {lastReplyMeta.tier} tier{lastReplyMeta.reason && lastReplyMeta.reason !== "manual" ? ` · auto: ${lastReplyMeta.reason}` : ""}
                    </small>
                  </div>
                )}
                <div className="context-row"><span>Messages</span><strong>{active.messages.length}</strong></div>
                <div className="context-row"><span>Memories in context</span><strong>{ws.settings.memoryEnabled ? Math.min(ws.memories.length, 25) : "off"}</strong></div>
                <div className="context-row"><span>Files in chat</span><strong>{new Set(active.messages.flatMap((m) => m.attachments ?? [])).size}</strong></div>
                <div className="context-row"><span>Thinking</span><strong>{ws.settings.thinking ? "on" : "off"}</strong></div>
                <div className="context-section">
                  <div className="section-label">Project</div>
                  <select className="wide-select" value={active.projectId ?? ""} onChange={(e) => updateChat(active.id, (c) => ({ ...c, projectId: e.target.value || undefined }))} aria-label="Project">
                    <option value="">No project</option>
                    {ws.projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="context-section">
                  <div className="section-label">Conversation</div>
                  <button className="wide-btn" onClick={() => { setRenaming(active); setRenameText(active.title); }}>Rename</button>
                  <button className="wide-btn" onClick={() => updateChat(active.id, (c) => ({ ...c, pinned: !c.pinned }))}>{active.pinned ? "Unpin" : "Pin to top"}</button>
                  <button className="wide-btn" onClick={() => exportChat(active)} disabled={!active.messages.length}>Export Markdown</button>
                  <button className="wide-btn" onClick={() => { updateChat(active.id, (c) => ({ ...c, archived: true, pinned: false })); newChatAction(); notify("Chat archived. Find it under Archived in the sidebar."); }} disabled={!active.messages.length}>Archive</button>
                  <button className="wide-btn danger" onClick={() => askDeleteChat(active)}>Delete</button>
                </div>
              </aside>
            )}
          </div>
        )}

        {tab === "memory" && (
          <MemoryPanel
            memories={ws.memories}
            enabled={ws.settings.memoryEnabled}
            onToggle={(v) => setSettings({ memoryEnabled: v })}
            onAdd={remember}
            onRemove={(id) => update((w) => ({ ...w, memories: w.memories.filter((m) => m.id !== id) }))}
            onEdit={(id, text) => update((w) => ({ ...w, memories: w.memories.map((m) => (m.id === id ? { ...m, text } : m)) }))}
          />
        )}

        {tab === "projects" && (
          <ProjectsPanel
            projects={ws.projects}
            chats={ws.chats}
            onNew={() => setEditingProject("new")}
            onEdit={setEditingProject}
            onOpen={(p) => { setProjectFilter(p.id); setTab("chat"); setSidebarOpen(true); }}
            onNewChatIn={(p) => { setProjectFilter(p.id); createChat(p.id); setTab("chat"); setFocusSignal((n) => n + 1); }}
            onDelete={(p) =>
              setConfirm({
                title: `Delete "${p.name}"?`,
                body: "Its chats are kept and moved out of the project.",
                label: "Delete project",
                danger: true,
                run: () => {
                  update((w) => ({ ...w, projects: w.projects.filter((x) => x.id !== p.id), chats: w.chats.map((c) => (c.projectId === p.id ? { ...c, projectId: undefined } : c)) }));
                  if (projectFilter === p.id) setProjectFilter(null);
                },
              })
            }
          />
        )}

        {tab === "files" && (
          <FilesPanel
            files={ws.files}
            chats={ws.chats}
            pendingIds={pending}
            onUpload={(f) => void ingest(f, false)}
            onAttach={(f) => {
              setPending((p) => (p.includes(f.id) || p.length >= MAX_ATTACH_PER_MESSAGE ? p : [...p, f.id]));
              setTab("chat");
              setFocusSignal((n) => n + 1);
              notify(`${f.name} attached to your next message`);
            }}
            onDelete={(f) =>
              setConfirm({
                title: `Delete ${f.name}?`,
                body: "Chats that used it will show it as a deleted file, and it won't be sent as context again.",
                label: "Delete file",
                danger: true,
                run: () => {
                  update((w) => ({ ...w, files: w.files.filter((x) => x.id !== f.id) }));
                  setPending((p) => p.filter((x) => x !== f.id));
                },
              })
            }
          />
        )}

        {tab === "settings" && (
          <SettingsPanel
            settings={ws.settings}
            onChange={(patch) => { setSettings(patch); if ("apiKey" in patch) { setLastError(null); notify(patch.apiKey ? "API key saved" : "API key removed"); } }}
            server={server}
            remaining={remaining}
            storageBytes={bytes}
            counts={{ chats: ws.chats.filter((c) => c.messages.length).length, memories: ws.memories.length, projects: ws.projects.length, files: ws.files.length }}
            onTestKey={testKey}
            onExport={() => { downloadText(`koreai-backup-${new Date().toISOString().slice(0, 10)}.json`, exportWorkspace(ws), "application/json"); notify("Backup downloaded"); }}
            onImport={(f) => void doImport(f)}
            onClearAll={() =>
              setConfirm({
                title: "Delete everything?",
                body: "All chats, projects, memories, files and settings in this browser will be erased. Export a backup first if you might need them.",
                label: "Delete everything",
                danger: true,
                run: () => {
                  abortRef.current?.abort();
                  update(() => emptyWorkspace());
                  setProjectFilter(null);
                  setPending([]);
                  setTab("chat");
                  notify("Workspace cleared");
                },
              })
            }
          />
        )}
      </section>

      {paletteOpen && <CommandPalette commands={commands} chats={ws.chats} onOpenChat={openChat} onClose={() => setPaletteOpen(false)} />}

      {renaming && (
        <Dialog
          title="Rename conversation"
          onClose={() => setRenaming(null)}
          footer={
            <>
              <button onClick={() => setRenaming(null)}>Cancel</button>
              <button className="primary-btn" disabled={!renameText.trim()} onClick={() => { updateChat(renaming.id, (c) => ({ ...c, title: renameText.trim().slice(0, 80) })); setRenaming(null); }}>
                Rename
              </button>
            </>
          }
        >
          <input
            className="dialog-input"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && renameText.trim()) { updateChat(renaming.id, (c) => ({ ...c, title: renameText.trim().slice(0, 80) })); setRenaming(null); } }}
            aria-label="Conversation title"
            maxLength={80}
          />
        </Dialog>
      )}

      {moving && (
        <Dialog title="Move to project" onClose={() => setMoving(null)}>
          <div className="move-list">
            <button className={!moving.projectId ? "on" : ""} onClick={() => { updateChat(moving.id, (c) => ({ ...c, projectId: undefined })); setMoving(null); }}>
              <span>○</span> No project
            </button>
            {ws.projects.map((p) => (
              <button key={p.id} className={moving.projectId === p.id ? "on" : ""} onClick={() => { updateChat(moving.id, (c) => ({ ...c, projectId: p.id })); setMoving(null); notify(`Moved to ${p.name}`); }}>
                <span style={{ color: p.color }}>●</span> {p.name}
              </button>
            ))}
            <button className="dashed" onClick={() => { setMoving(null); setEditingProject("new"); }}>＋ New project…</button>
          </div>
        </Dialog>
      )}

      {editingProject && (
        <ProjectEditor
          project={editingProject === "new" ? undefined : editingProject}
          onSave={(p) => { saveProject(p); notify(p.id ? "Project saved" : "Project created"); }}
          onClose={() => setEditingProject(null)}
        />
      )}

      {confirm && (
        <Dialog
          title={confirm.title}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button onClick={() => setConfirm(null)}>Cancel</button>
              <button className={confirm.danger ? "danger-btn solid" : "primary-btn"} onClick={() => { confirm.run(); setConfirm(null); }}>
                {confirm.label}
              </button>
            </>
          }
        >
          <p className="dialog-text">{confirm.body}</p>
        </Dialog>
      )}

      {toast && (
        <div className="toast" role="status">
          <span className="status-dot" /> {toast}
        </div>
      )}
    </main>
  );
}

