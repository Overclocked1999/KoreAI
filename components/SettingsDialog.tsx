"use client";

import { useEffect, useRef, useState } from "react";
import { PROVIDER_NAMES, type ProviderId } from "@/lib/catalog";
import { fetchModels } from "@/lib/client";
import { storageEstimate } from "@/lib/db";
import type { Settings } from "@/lib/types";
import { Icon } from "./icons";
import { Dialog } from "./ui";

type Tab = "general" | "keys" | "search" | "data";

type Props = {
  settings: Settings;
  initialTab?: Tab;
  serverKey: boolean;
  chatCount: number;
  onChange: (patch: Partial<Settings>) => void;
  onKeyChanged: (p: ProviderId) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onDeleteAll: () => void;
  onClose: () => void;
};

const PROVIDERS: { id: ProviderId; hint: string; url: string; note: string }[] = [
  { id: "nvidia", hint: "nvapi-…", url: "https://build.nvidia.com", note: "Free. Without it you share KoreAI's key under a small rate limit." },
  { id: "openrouter", hint: "sk-or-…", url: "https://openrouter.ai/keys", note: "One key for hundreds of models, including free ones." },
  { id: "openai", hint: "sk-…", url: "https://platform.openai.com/api-keys", note: "GPT models." },
  { id: "anthropic", hint: "sk-ant-…", url: "https://console.anthropic.com/settings/keys", note: "Claude models." },
  { id: "groq", hint: "gsk_…", url: "https://console.groq.com/keys", note: "Very fast open models." },
];

function KeyRow({ p, value, onSave }: { p: (typeof PROVIDERS)[number]; value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const id = `key-${p.id}`;

  const test = async () => {
    const key = draft.trim();
    if (!key) return;
    setTesting(true);
    setStatus(null);
    const r = await fetchModels(p.id, key).catch((e) => ({ models: [], live: false, error: (e as Error).message }));
    setTesting(false);
    if (r.error || !r.models.length) setStatus({ ok: false, text: r.error || "No chat models found for this key." });
    else {
      setStatus({ ok: true, text: `Works: ${r.models.length} models available.` });
      if (key !== value) onSave(key);
    }
  };

  return (
    <div className="key-row">
      <div className="key-label">
        <label htmlFor={id}>{PROVIDER_NAMES[p.id]}</label>
        <a href={p.url} target="_blank" rel="noopener noreferrer">
          Get a key
        </a>
      </div>
      <p className="field-help">{p.note}</p>
      <div className="key-input">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          placeholder={p.hint}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setStatus(null);
          }}
          onBlur={() => draft.trim() !== value && onSave(draft.trim())}
        />
        <button className="icon-btn" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide key" : "Show key"} title={show ? "Hide" : "Show"}>
          <Icon name="eye" />
        </button>
        <button className="btn" onClick={test} disabled={!draft.trim() || testing}>
          {testing ? "Testing…" : "Test"}
        </button>
        {value && (
          <button
            className="btn ghost"
            onClick={() => {
              setDraft("");
              setStatus(null);
              onSave("");
            }}
          >
            Remove
          </button>
        )}
      </div>
      {status && <p className={`field-status ${status.ok ? "ok" : "bad"}`}>{status.text}</p>}
    </div>
  );
}

export function SettingsDialog(p: Props) {
  const [tab, setTab] = useState<Tab>(p.initialTab ?? "general");
  const [usage, setUsage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const s = p.settings;

  useEffect(() => {
    if (tab !== "data") return;
    storageEstimate().then((e) => e && setUsage(`${(e.usage / 1048576).toFixed(1)} MB used of ${(e.quota / 1073741824).toFixed(1)} GB available to this site`));
  }, [tab]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "general", label: "General" },
    { id: "keys", label: "Models & keys" },
    { id: "search", label: "Web search" },
    { id: "data", label: "Data" },
  ];

  return (
    <Dialog title="Settings" onClose={p.onClose} wide>
      <div className="settings">
        <nav className="settings-tabs" role="tablist" aria-label="Settings sections">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="settings-body">
          {tab === "general" && (
            <>
              <fieldset className="field">
                <legend>Theme</legend>
                <div className="seg">
                  {(["dark", "light", "system"] as const).map((t) => (
                    <button key={t} className={s.theme === t ? "on" : ""} aria-pressed={s.theme === t} onClick={() => p.onChange({ theme: t })}>
                      {t[0].toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field">
                <legend>Send messages with</legend>
                <div className="seg">
                  <button className={s.sendWith === "enter" ? "on" : ""} aria-pressed={s.sendWith === "enter"} onClick={() => p.onChange({ sendWith: "enter" })}>
                    Enter
                  </button>
                  <button className={s.sendWith === "ctrl-enter" ? "on" : ""} aria-pressed={s.sendWith === "ctrl-enter"} onClick={() => p.onChange({ sendWith: "ctrl-enter" })}>
                    Ctrl + Enter
                  </button>
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="instructions">Custom instructions</label>
                <p className="field-help">What every model should know about you and how you like answers. Sent with each message.</p>
                <textarea
                  id="instructions"
                  rows={7}
                  defaultValue={s.instructions}
                  placeholder="For example: I'm a CS student and backend developer. Keep answers short, use metric units, show code in TypeScript or Rust."
                  onBlur={(e) => p.onChange({ instructions: e.target.value })}
                />
              </div>
            </>
          )}

          {tab === "keys" && (
            <>
              <p className="settings-intro">
                Keys stay in this browser. They are sent only with your own requests, through KoreAI&apos;s server to that provider, and are never stored there.
                {!p.serverKey && " This deployment has no shared NVIDIA key, so add your own to start."}
              </p>
              {PROVIDERS.map((pr) => (
                <KeyRow
                  key={pr.id}
                  p={pr}
                  value={s.keys[pr.id] ?? ""}
                  onSave={(v) => {
                    p.onChange({ keys: { ...s.keys, [pr.id]: v || undefined } });
                    p.onKeyChanged(pr.id);
                  }}
                />
              ))}
            </>
          )}

          {tab === "search" && (
            <>
              <p className="settings-intro">With a search key, the Search button in the message box looks up the web first and the answer cites its sources.</p>
              <fieldset className="field">
                <legend>Search provider</legend>
                <div className="seg">
                  <button className={s.searchProvider === "tavily" ? "on" : ""} aria-pressed={s.searchProvider === "tavily"} onClick={() => p.onChange({ searchProvider: "tavily" })}>
                    Tavily
                  </button>
                  <button className={s.searchProvider === "brave" ? "on" : ""} aria-pressed={s.searchProvider === "brave"} onClick={() => p.onChange({ searchProvider: "brave" })}>
                    Brave Search
                  </button>
                </div>
              </fieldset>
              <div className="field">
                <div className="key-label">
                  <label htmlFor="search-key">{s.searchProvider === "tavily" ? "Tavily" : "Brave Search"} key</label>
                  <a href={s.searchProvider === "tavily" ? "https://app.tavily.com" : "https://api-dashboard.search.brave.com"} target="_blank" rel="noopener noreferrer">
                    Get a key
                  </a>
                </div>
                <p className="field-help">{s.searchProvider === "tavily" ? "Free plan: 1,000 searches a month." : "Free plan available."}</p>
                <input id="search-key" type="password" autoComplete="off" spellCheck={false} defaultValue={s.searchKey} onBlur={(e) => p.onChange({ searchKey: e.target.value.trim() })} />
              </div>
            </>
          )}

          {tab === "data" && (
            <>
              <p className="settings-intro">
                Your {p.chatCount} chat{p.chatCount === 1 ? "" : "s"}, projects and settings are stored in this browser only.
                {usage ? ` ${usage}.` : ""}
              </p>
              <div className="field row">
                <button className="btn" onClick={p.onExport}>
                  <Icon name="download" size={14} /> Export everything (JSON)
                </button>
                <button className="btn" onClick={() => file.current?.click()}>
                  Import a backup
                </button>
                <input
                  ref={file}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) p.onImport(f);
                    e.target.value = "";
                  }}
                />
              </div>
              <p className="field-help">Importing adds the backup&apos;s chats and projects to what is here. Backups from KoreAI 0.4 work too.</p>
              <div className="danger-zone">
                <strong>Delete all chats</strong>
                <p className="field-help">Removes every chat and project from this browser. Keys and settings are kept. This can&apos;t be undone.</p>
                {confirmDelete ? (
                  <div className="row">
                    <button className="btn danger" onClick={() => { p.onDeleteAll(); setConfirmDelete(false); }}>
                      Delete {p.chatCount} chat{p.chatCount === 1 ? "" : "s"}
                    </button>
                    <button className="btn ghost" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button className="btn danger" onClick={() => setConfirmDelete(true)} disabled={!p.chatCount}>
                    Delete all chats…
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
