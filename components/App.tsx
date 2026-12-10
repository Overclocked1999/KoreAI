"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { artifactsOf, type Artifact } from "@/lib/artifacts";
import { describeModel, parseModelKey, type ProviderId } from "@/lib/catalog";
import { fetchModels, streamChat, systemPrompt, toApiMessages } from "@/lib/client";
import { clearWorkspace } from "@/lib/db";
import { encodeShare } from "@/lib/share";
import { normalise } from "@/lib/storage";
import type { StreamEvent } from "@/lib/stream";
import { addMessage, branch, newChat, siblings, switchSibling, titleFrom, uid, updateMessage } from "@/lib/tree";
import type { Attachment, Chat, Message, Project, Settings, Workspace } from "@/lib/types";
import { useWorkspace } from "@/lib/useWorkspace";
import { ArtifactPanel } from "./ArtifactPanel";
import { Composer, type ComposerHandle } from "./Composer";
import { CommandPalette, ImageViewer, MoveDialog, ProjectDialog, RenameDialog, ShareDialog, ShortcutsDialog, type Command } from "./Dialogs";
import { Icon, Logo } from "./icons";
import { MessageView } from "./MessageView";
import { ModelPicker, type ModelLists } from "./ModelPicker";
import { SettingsDialog } from "./SettingsDialog";
import { Sidebar, type ChatAction } from "./Sidebar";
import { downloadText, LoadingShell, Menu, slug } from "./ui";

type DialogState =
  | { kind: "settings"; tab?: "general" | "keys" | "search" | "data" }
  | { kind: "project"; id: string | null }
  | { kind: "rename"; id: string }
  | { kind: "move"; id: string }
  | { kind: "share"; url: string; images: boolean }
  | { kind: "image"; src: string }
  | { kind: "palette" }
  | { kind: "shortcuts" }
  | null;

type Toast = { id: string; text: string; bad?: boolean; action?: { label: string; run: () => void } };
type OpenArtifact = { chatId: string; msgId: string; title: string; lang: string; code: string; previewable: boolean };

const SUGGESTIONS = [
  { label: "Explain a concept", text: "Explain how TLS 1.3 handshakes work, step by step." },
  { label: "Write code", text: "Write a Python script that checks which hosts in a list have working IPv6." },
  { label: "Draw a diagram", text: "Draw a mermaid diagram of a CI/CD pipeline with build, test and deploy stages." },
  { label: "Make a web page", text: "Make a single-file HTML page with a pomodoro timer, styled in a calm dark theme." },
];

export default function App() {
  const { ws, update, updateChat, saveError } = useWorkspace();
  if (!ws) return <LoadingShell />;
  return <Shell ws={ws} update={update} updateChat={updateChat} saveError={saveError} />;
}

function chatMarkdown(chat: Chat): string {
  const lines = [`# ${chat.title}`, ""];
  for (const m of branch(chat)) {
    lines.push(m.role === "user" ? "**You**" : `**KoreAI${m.meta?.model ? ` (${m.meta.model})` : ""}**`, "", m.content || (m.error ? `_${m.error}_` : ""), "");
  }
  return lines.join("\n");
}

function Shell({
  ws,
  update,
  updateChat,
  saveError,
}: {
  ws: Workspace;
  update: (fn: (w: Workspace) => Workspace) => void;
  updateChat: (id: string, fn: (c: Chat) => Chat) => void;
  saveError: string | null;
}) {
  const settings = ws.settings;
  const active = ws.chats.find((c) => c.id === ws.activeId) ?? null;
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [draftModel, setDraftModel] = useState(settings.defaultModel);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [artifact, setArtifact] = useState<OpenArtifact | null>(null);
  const [streaming, setStreaming] = useState<{ chatId: string; msgId: string } | null>(null);
  const [lists, setLists] = useState<ModelLists>({});
  const [serverKey, setServerKey] = useState(true);
  const [search, setSearch] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [usage, setUsage] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const abortRef = useRef<AbortController | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const dark = settings.theme === "system" ? systemDark : settings.theme === "dark";
  const currentModel = active?.model ?? draftModel;
  const project = ws.projects.find((p) => p.id === (active ? active.projectId : projectFilter)) ?? null;
  const keyed = (Object.keys(settings.keys) as ProviderId[]).filter((k) => settings.keys[k] && k !== "nvidia");

  // ── theme ─────────────────────────────────────────
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("koreai.theme", settings.theme);
    } catch {
      /* ignore */
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0f1115" : "#f7f7f5");
  }, [dark, settings.theme]);

  // ── toasts ────────────────────────────────────────
  const toast = useCallback((text: string, opts: Omit<Toast, "id" | "text"> = {}) => {
    const id = uid();
    setToasts((t) => [...t.slice(-2), { id, text, ...opts }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts.action ? 7000 : 4500);
  }, []);

  // ── models ────────────────────────────────────────
  const fetchList = useCallback(
    (p: ProviderId) =>
      fetchModels(p, settings.keys[p])
        .then((r) => {
          setLists((l) => ({ ...l, [p]: r }));
          if (p === "nvidia" && r.serverKey !== undefined) setServerKey(r.serverKey);
        })
        .catch((e) => setLists((l) => ({ ...l, [p]: { models: [], live: false, error: (e as Error).message } }))),
    [settings.keys],
  );
  const loadList = useCallback(
    (p: ProviderId) => {
      setLists((l) => ({ ...l, [p]: "loading" }));
      void fetchList(p);
    },
    [fetchList],
  );
  useEffect(() => {
    // Load (and reload when the NVIDIA key changes).
    void fetchList("nvidia");
  }, [fetchList, settings.keys.nvidia]);

  const nvidiaList = lists.nvidia && lists.nvidia !== "loading" ? lists.nvidia : null;
  const needsKey = !serverKey && !settings.keys.nvidia && (currentModel === "auto" || currentModel.startsWith("nvidia:"));

  // ── workspace helpers ─────────────────────────────
  const setSettings = useCallback((patch: Partial<Settings>) => update((w) => ({ ...w, settings: { ...w.settings, ...patch } })), [update]);

  const commitChat = useCallback(
    (chat: Chat) =>
      update((w) => ({
        ...w,
        chats: w.chats.some((c) => c.id === chat.id) ? w.chats.map((c) => (c.id === chat.id ? chat : c)) : [chat, ...w.chats],
        activeId: chat.id,
      })),
    [update],
  );

  const selectChat = useCallback(
    (id: string | null) => {
      update((w) => ({ ...w, activeId: id }));
      setSidebarOpen(false);
      stick.current = true;
      if (artifact && artifact.chatId !== id) setArtifact(null);
      setTimeout(() => composer.current?.focus(), 0);
    },
    [update, artifact],
  );

  const newChatView = useCallback(() => {
    update((w) => ({ ...w, activeId: null }));
    setArtifact(null);
    setSidebarOpen(false);
    setTimeout(() => composer.current?.focus(), 0);
  }, [update]);

  // ── streaming ─────────────────────────────────────
  const runReply = useCallback(
    async (chat: Chat, parentId: string) => {
      const asst: Message = { id: uid(), parentId, role: "assistant", content: "", createdAt: Date.now(), model: chat.model };
      const withReply = addMessage(chat, asst);
      commitChat(withReply);
      const history = branch(withReply, parentId);
      const proj = ws.projects.find((p) => p.id === chat.projectId);
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming({ chatId: chat.id, msgId: asst.id });
      stick.current = true;

      const started = Date.now();
      let content = "";
      let reasoning = "";
      let reasoningStart = 0;
      let reasoningMs: number | undefined;
      let firstTokenMs: number | undefined;
      let sources: Message["sources"];
      let meta: NonNullable<Message["meta"]> = {};
      let error: string | undefined;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const flush = (final = false) => {
        timer = null;
        const patch: Partial<Message> = { content, reasoning: reasoning || undefined, sources, meta: { ...meta, firstTokenMs, reasoningMs, ...(final ? { totalMs: Date.now() - started } : {}) } };
        if (error) patch.error = error;
        updateChat(chat.id, (c) => updateMessage(c, asst.id, patch));
      };
      const schedule = () => {
        if (!timer) timer = setTimeout(() => flush(), 50);
      };

      const onEvent = (e: StreamEvent) => {
        if (e.t === "meta") meta = { ...meta, model: e.model, provider: e.provider, tier: e.tier, reason: e.reason };
        else if (e.t === "reasoning") {
          if (!reasoningStart) reasoningStart = Date.now();
          reasoning += e.v;
        } else if (e.t === "text") {
          if (firstTokenMs === undefined) firstTokenMs = Date.now() - started;
          if (reasoningStart && reasoningMs === undefined) reasoningMs = Date.now() - reasoningStart;
          content += e.v;
        } else if (e.t === "sources") sources = e.v;
        else if (e.t === "usage") meta = { ...meta, outTokens: e.out ?? meta.outTokens };
        else if (e.t === "error") {
          if (e.v.startsWith("Search failed")) toast(e.v, { bad: true });
          else error = e.v;
        }
        schedule();
      };

      try {
        await streamChat(
          { model: chat.model, messages: toApiMessages(history), system: systemPrompt(settings, proj), thinking: settings.thinking, search: search ? settings.searchProvider : null },
          settings,
          controller.signal,
          {
            onEvent,
            onHeaders: (h) => {
              const lim = h.get("X-RateLimit-Limit");
              const rem = h.get("X-RateLimit-Remaining");
              setUsage(h.get("X-Kore-Key") === "server" && lim && rem ? `Shared key: ${rem} of ${lim} left` : null);
            },
          },
        );
        if (!content && !error) error = reasoning ? "The model only produced reasoning and no answer. Try again or pick another model." : "The model returned an empty answer. Try again or pick another model.";
      } catch (err) {
        if (controller.signal.aborted) {
          updateChat(chat.id, (c) => updateMessage(c, asst.id, { stopped: true }));
        } else {
          error = (err as Error).message || "Something went wrong.";
          if ((err as { code?: string }).code === "no_key" || (err as { code?: string }).code === "bad_key") {
            toast(error, { bad: true, action: { label: "Open settings", run: () => setDialog({ kind: "settings", tab: "keys" }) } });
          }
        }
      } finally {
        if (timer) clearTimeout(timer);
        if (reasoningStart && reasoningMs === undefined) reasoningMs = Date.now() - reasoningStart;
        flush(true);
        abortRef.current = null;
        setStreaming(null);
      }
    },
    [commitChat, updateChat, ws.projects, settings, search, toast],
  );

  const send = useCallback(
    (text: string, attachments: Attachment[]) => {
      if (streaming) return;
      if (needsKey) {
        setDialog({ kind: "settings", tab: "keys" });
        toast("Add your free NVIDIA key first. This deployment has no shared key.", { bad: true });
        return;
      }
      const chat = active ?? newChat(draftModel, projectFilter ?? undefined);
      const user: Message = { id: uid(), parentId: chat.leafId, role: "user", content: text, attachments: attachments.length ? attachments : undefined, createdAt: Date.now() };
      let next = addMessage(chat, user);
      if (!Object.keys(chat.messages).length) next = { ...next, title: titleFrom(text || attachments[0]?.name || "New chat") };
      commitChat(next);
      void runReply(next, user.id);
    },
    [streaming, needsKey, active, draftModel, projectFilter, commitChat, runReply, toast],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const onRegenerate = useCallback(
    (id: string) => {
      if (!active || streaming) return;
      const m = active.messages[id];
      if (m?.parentId) void runReply(active, m.parentId);
    },
    [active, streaming, runReply],
  );

  const onEdit = useCallback(
    (id: string, text: string) => {
      if (!active || streaming) return;
      const old = active.messages[id];
      if (!old) return;
      const user: Message = { id: uid(), parentId: old.parentId, role: "user", content: text, attachments: old.attachments, createdAt: Date.now() };
      const next = addMessage(active, user);
      commitChat(next);
      void runReply(next, user.id);
    },
    [active, streaming, commitChat, runReply],
  );

  const onSwitch = useCallback((id: string, dir: -1 | 1) => active && updateChat(active.id, (c) => switchSibling(c, id, dir)), [active, updateChat]);

  const onBranch = useCallback(
    (id: string) => {
      if (!active) return;
      const path = branch(active, id);
      const chat: Chat = { ...newChat(active.model, active.projectId), title: `${active.title} (branch)`, messages: Object.fromEntries(path.map((m) => [m.id, m])), leafId: id };
      commitChat(chat);
      toast("Branched into a new chat.");
    },
    [active, commitChat, toast],
  );

  const onOpenArtifact = useCallback(
    (msgId: string, a: Artifact) => {
      if (!active) return;
      setArtifact((cur) => (cur && cur.msgId === msgId && cur.title === a.title && cur.lang === a.lang ? null : { chatId: active.id, msgId, ...a }));
    },
    [active],
  );

  const onImage = useCallback((src: string) => setDialog({ kind: "image", src }), []);

  const pickModel = useCallback(
    (key: string) => {
      setDraftModel(key);
      setSettings({ defaultModel: key });
      if (active) updateChat(active.id, (c) => ({ ...c, model: key }));
    },
    [active, setSettings, updateChat],
  );

  // ── chat actions ──────────────────────────────────
  const shareChat = useCallback(
    async (chat: Chat) => {
      const path = branch(chat).filter((m) => m.content);
      const fragment = await encodeShare({ v: 1, title: chat.title, messages: path.map((m) => ({ role: m.role, content: m.content, model: m.meta?.model })) });
      setDialog({ kind: "share", url: `${location.origin}/share#${fragment}`, images: path.some((m) => m.attachments?.some((a) => a.kind === "image")) });
    },
    [],
  );

  const chatAction = useCallback(
    (id: string, action: ChatAction) => {
      const chat = ws.chats.find((c) => c.id === id);
      if (!chat) return;
      if (action === "pin") updateChat(id, (c) => ({ ...c, pinned: !c.pinned || undefined }));
      if (action === "rename") setDialog({ kind: "rename", id });
      if (action === "move") setDialog({ kind: "move", id });
      if (action === "share") void shareChat(chat);
      if (action === "export-md") downloadText(`${slug(chat.title)}.md`, chatMarkdown(chat), "text/markdown");
      if (action === "export-json") downloadText(`${slug(chat.title)}.json`, JSON.stringify(chat, null, 2), "application/json");
      if (action === "delete") {
        if (streaming?.chatId === id) stop();
        update((w) => ({ ...w, chats: w.chats.filter((c) => c.id !== id), activeId: w.activeId === id ? null : w.activeId }));
        if (artifact?.chatId === id) setArtifact(null);
        toast(`Deleted "${chat.title}".`, { action: { label: "Undo", run: () => update((w) => ({ ...w, chats: [chat, ...w.chats] })) } });
      }
    },
    [ws.chats, updateChat, shareChat, streaming, stop, update, artifact, toast],
  );

  // ── keyboard ──────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog((d) => (d?.kind === "palette" ? null : { kind: "palette" }));
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChatView();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setSidebarHidden((v) => !v);
      } else if (mod && e.key === "/") {
        e.preventDefault();
        composer.current?.focus();
      } else if (e.key === "Escape" && !dialog) {
        if (abortRef.current) stop();
        else if (artifact) setArtifact(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, artifact, newChatView, stop]);

  // ── scrolling ─────────────────────────────────────
  const visible = useMemo(() => (active ? branch(active) : []), [active]);
  const lastContent = visible.length ? visible[visible.length - 1].content.length + (visible[visible.length - 1].reasoning?.length ?? 0) : 0;
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [visible.length, lastContent, active?.id]);

  // ── artifact (follows the live message) ───────────
  const liveArtifact = useMemo<Artifact | null>(() => {
    if (!artifact) return null;
    const chat = ws.chats.find((c) => c.id === artifact.chatId);
    const msg = chat?.messages[artifact.msgId];
    const found = msg ? artifactsOf(msg.content).find((a) => a.title === artifact.title && a.lang === artifact.lang) : undefined;
    return found ?? artifact;
  }, [artifact, ws.chats]);

  const commands: Command[] = [
    { id: "new", label: "New chat", hint: "Ctrl Shift O", icon: "plus", run: newChatView },
    { id: "project", label: "New project", icon: "folder", run: () => setDialog({ kind: "project", id: null }) },
    { id: "theme", label: dark ? "Switch to light theme" : "Switch to dark theme", icon: dark ? "sun" : "moon", run: () => setSettings({ theme: dark ? "light" : "dark" }) },
    { id: "sidebar", label: sidebarHidden ? "Show sidebar" : "Hide sidebar", hint: "Ctrl Shift S", icon: "sidebar", run: () => setSidebarHidden((v) => !v) },
    { id: "keys", label: "Add or change API keys", icon: "key", run: () => setDialog({ kind: "settings", tab: "keys" }) },
    { id: "settings", label: "Settings", icon: "settings", run: () => setDialog({ kind: "settings" }) },
    { id: "shortcuts", label: "Keyboard shortcuts", icon: "keyboard", run: () => setDialog({ kind: "shortcuts" }) },
    ...(active
      ? [
          { id: "share", label: "Share this chat", icon: "share" as const, run: () => void shareChat(active) },
          { id: "export", label: "Export this chat as Markdown", icon: "download" as const, run: () => chatAction(active.id, "export-md") },
        ]
      : []),
  ];

  const info = currentModel === "auto" ? null : parseModelKey(currentModel);
  const visionWarning = !!info && !describeModel(info.provider, info.id).vision && !(nvidiaList?.models.find((m) => m.key === currentModel)?.vision ?? false);
  const busy = !!streaming;
  const dialogChat = dialog && (dialog.kind === "rename" || dialog.kind === "move") ? ws.chats.find((c) => c.id === dialog.id) : undefined;

  return (
    <div className={`app${sidebarHidden ? " no-sidebar" : ""}${liveArtifact ? " with-artifact" : ""}`}>
      <Sidebar
        chats={ws.chats}
        projects={ws.projects}
        activeId={ws.activeId}
        projectId={projectFilter}
        usage={usage}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelectChat={selectChat}
        onNewChat={newChatView}
        onSelectProject={(id) => {
          setProjectFilter(id);
          if (id) newChatView();
        }}
        onNewProject={() => setDialog({ kind: "project", id: null })}
        onEditProject={(id) => setDialog({ kind: "project", id })}
        onChatAction={chatAction}
        onOpenSettings={() => setDialog({ kind: "settings" })}
      />

      <main className="main">
        <header className="topbar">
          <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar">
            <Icon name="menu" />
          </button>
          <button className="icon-btn desktop-only" onClick={() => setSidebarHidden((v) => !v)} aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"} title="Sidebar (Ctrl Shift S)">
            <Icon name="sidebar" />
          </button>
          <ModelPicker value={currentModel} lists={lists} keyed={keyed} onChange={pickModel} onLoad={loadList} onAddProvider={() => setDialog({ kind: "settings", tab: "keys" })} />
          {project && (
            <span className="topbar-project">
              in <b>{project.name}</b>
            </span>
          )}
          <span className="spacer" />
          {active && Object.keys(active.messages).length > 0 && (
            <>
              <button className="btn ghost small desktop-only" onClick={() => void shareChat(active)}>
                <Icon name="share" size={14} /> Share
              </button>
              <Menu
                className="topbar-menu"
                ariaLabel="Chat actions"
                label={<Icon name="more" />}
                items={[
                  { label: "Rename", onClick: () => chatAction(active.id, "rename") },
                  { label: "Move to project", onClick: () => chatAction(active.id, "move") },
                  { label: "Share link", onClick: () => chatAction(active.id, "share") },
                  { label: "Export as Markdown", onClick: () => chatAction(active.id, "export-md") },
                  { label: "Export as JSON", onClick: () => chatAction(active.id, "export-json") },
                  "divider",
                  { label: "Delete chat", danger: true, onClick: () => chatAction(active.id, "delete") },
                ]}
              />
            </>
          )}
        </header>

        <div
          className="scroller"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {visible.length === 0 ? (
            <div className="welcome">
              <Logo size={44} />
              <h1>{project ? `New chat in ${project.name}` : "What can I help with?"}</h1>
              {needsKey ? (
                <p className="welcome-sub">
                  Add a free NVIDIA key to start.{" "}
                  <button className="link-btn" onClick={() => setDialog({ kind: "settings", tab: "keys" })}>
                    Open settings
                  </button>
                </p>
              ) : (
                <p className="welcome-sub">Pick a model above or leave it on Auto. Chats stay in this browser.</p>
              )}
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s.label} onClick={() => { composer.current?.setText(s.text); composer.current?.focus(); }}>
                    <strong>{s.label}</strong>
                    <span>{s.text}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread">
              {visible.map((m) => {
                const sib = siblings(active!, m.id);
                return (
                  <MessageView
                    key={m.id}
                    msg={m}
                    sibling={{ index: sib.index, count: sib.list.length }}
                    streaming={streaming?.msgId === m.id}
                    busy={busy}
                    activeArtifact={liveArtifact && artifact?.msgId === m.id ? `${liveArtifact.title}|${liveArtifact.lang}` : null}
                    onEdit={onEdit}
                    onRegenerate={onRegenerate}
                    onSwitch={onSwitch}
                    onBranch={onBranch}
                    onOpenArtifact={onOpenArtifact}
                    onImage={onImage}
                  />
                );
              })}
            </div>
          )}
        </div>

        {saveError && (
          <div className="save-error" role="alert">
            <Icon name="warning" size={14} /> Couldn&apos;t save to this browser: {saveError}. Export a backup from Settings → Data.
          </div>
        )}
        <div className="composer-wrap">
          <Composer
            ref={composer}
            streaming={busy}
            sendWith={settings.sendWith}
            thinking={settings.thinking}
            search={search}
            searchReady={!!settings.searchKey}
            visionWarning={visionWarning}
            onToggleThinking={() => setSettings({ thinking: !settings.thinking })}
            onToggleSearch={() => {
              if (!search && !settings.searchKey) toast("Web search needs a Tavily or Brave key, unless this server has one.", { action: { label: "Add a key", run: () => setDialog({ kind: "settings", tab: "search" }) } });
              setSearch((v) => !v);
            }}
            onSend={send}
            onStop={stop}
            onError={(m) => toast(m, { bad: true })}
          />
          <p className="disclaimer">Models make mistakes. Check important answers.</p>
        </div>
      </main>

      {liveArtifact && artifact && (
        <ArtifactPanel key={`${artifact.msgId}|${artifact.title}|${artifact.lang}`} artifact={liveArtifact} live={streaming?.msgId === artifact.msgId} dark={dark} onClose={() => setArtifact(null)} />
      )}

      {dialog?.kind === "settings" && (
        <SettingsDialog
          settings={settings}
          initialTab={dialog.tab}
          serverKey={serverKey}
          chatCount={ws.chats.filter((c) => Object.keys(c.messages).length).length}
          onChange={setSettings}
          onKeyChanged={(p) => setLists((l) => ({ ...l, [p]: undefined }))}
          onExport={() => downloadText(`koreai-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ ...ws, settings: { ...ws.settings, keys: {}, searchKey: "" } }, null, 2), "application/json")}
          onImport={async (file) => {
            try {
              const incoming = normalise(JSON.parse(await file.text()));
              update((w) => {
                const ids = new Set(w.chats.map((c) => c.id));
                const pids = new Set(w.projects.map((p) => p.id));
                return { ...w, chats: [...w.chats, ...incoming.chats.filter((c) => !ids.has(c.id))], projects: [...w.projects, ...incoming.projects.filter((p) => !pids.has(p.id))] };
              });
              toast(`Imported ${incoming.chats.length} chats and ${incoming.projects.length} projects.`);
            } catch {
              toast("That file isn't a KoreAI backup.", { bad: true });
            }
          }}
          onDeleteAll={() => {
            stop();
            setArtifact(null);
            update((w) => ({ ...w, chats: [], projects: [], activeId: null }));
            void clearWorkspace().catch(() => {});
            toast("All chats deleted.");
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "project" && (
        <ProjectDialog
          project={ws.projects.find((p) => p.id === dialog.id) ?? null}
          onError={(m) => toast(m, { bad: true })}
          onClose={() => setDialog(null)}
          onSave={(p: Project) => {
            update((w) => ({ ...w, projects: w.projects.some((x) => x.id === p.id) ? w.projects.map((x) => (x.id === p.id ? p : x)) : [...w.projects, p] }));
            if (!dialog.id) {
              setProjectFilter(p.id);
              newChatView();
            }
            setDialog(null);
          }}
          onDelete={(id) => {
            update((w) => ({ ...w, projects: w.projects.filter((p) => p.id !== id), chats: w.chats.map((c) => (c.projectId === id ? { ...c, projectId: undefined } : c)) }));
            if (projectFilter === id) setProjectFilter(null);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "rename" && dialogChat && (
        <RenameDialog
          title={dialogChat.title}
          onClose={() => setDialog(null)}
          onSave={(t) => {
            updateChat(dialogChat.id, (c) => ({ ...c, title: t }));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "move" && dialogChat && (
        <MoveDialog
          chat={dialogChat}
          projects={ws.projects}
          onClose={() => setDialog(null)}
          onMove={(pid) => {
            updateChat(dialogChat.id, (c) => ({ ...c, projectId: pid }));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "share" && <ShareDialog url={dialog.url} images={dialog.images} onClose={() => setDialog(null)} />}
      {dialog?.kind === "image" && <ImageViewer src={dialog.src} onClose={() => setDialog(null)} />}
      {dialog?.kind === "palette" && <CommandPalette commands={commands} chats={ws.chats} onOpenChat={selectChat} onClose={() => setDialog(null)} />}
      {dialog?.kind === "shortcuts" && <ShortcutsDialog onClose={() => setDialog(null)} />}

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.bad ? " bad" : ""}`}>
            <span>{t.text}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  setToasts((l) => l.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
