"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { describeModel, parseModelKey, PROVIDER_NAMES, type ModelInfo, type ProviderId, type Tag } from "@/lib/catalog";
import type { ModelList } from "@/lib/client";
import { Icon } from "./icons";

export type ModelLists = Partial<Record<ProviderId, ModelList | "loading">>;

type Props = {
  value: string;
  lists: ModelLists;
  keyed: ProviderId[];
  onChange: (key: string) => void;
  onLoad: (p: ProviderId) => void;
  onAddProvider: () => void;
};

const TAG_ORDER: Tag[] = ["reasoning", "vision", "code", "fast", "long context", "general", "preview"];

export function modelLabel(value: string, lists: ModelLists): { name: string; tags: Tag[] } {
  if (value === "auto") return { name: "Auto", tags: [] };
  for (const l of Object.values(lists)) {
    if (l && l !== "loading") {
      const hit = l.models.find((m) => m.key === value);
      if (hit) return { name: hit.name, tags: hit.tags };
    }
  }
  const p = parseModelKey(value);
  return p ? describeModel(p.provider, p.id) : { name: value, tags: [] };
}

export function TagChip({ tag }: { tag: Tag }) {
  return <span className={`tag tag-${tag.replace(" ", "-")}`}>{tag}</span>;
}

function HealthDot({ m }: { m: ModelInfo }) {
  if (m.provider !== "nvidia") return null;
  const map = { ok: "Healthy", slow: "Slow", unknown: "Not checked yet", down: "Not responding" } as const;
  const h = m.health ?? "unknown";
  const tps = m.speed?.tps;
  const wait = m.speed?.ttftMs;
  const detail = [tps ? `${Math.round(tps)} tokens/s` : "", wait ? `first token after ${(wait / 1000).toFixed(1)} s` : ""].filter(Boolean).join(", ");
  return (
    <span className="health" title={detail ? `${map[h]}: ${detail}` : map[h]}>
      <span className={`dot dot-${h}`} />
      <span className="health-text">{tps ? `${Math.round(tps)} tok/s` : map[h]}</span>
    </span>
  );
}

export function ModelPicker({ value, lists, keyed, onChange, onLoad, onAddProvider }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const label = modelLabel(value, lists);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    for (const p of ["nvidia", ...keyed] as ProviderId[]) if (!lists[p]) onLoad(p);
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open, keyed, lists, onLoad]);

  const sections = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (m: ModelInfo) => !needle || `${m.name} ${m.id} ${m.maker} ${m.tags.join(" ")}`.toLowerCase().includes(needle);
    return (["nvidia", ...keyed.filter((p) => p !== "nvidia")] as ProviderId[]).map((p) => {
      const l = lists[p];
      if (!l || l === "loading") return { provider: p, loading: true, models: [] as ModelInfo[], hidden: 0, error: undefined as string | undefined, more: 0 };
      const all = l.models.filter((m) => m.health !== "down");
      const filtered = all.filter(match);
      const cap = needle ? 60 : p === "nvidia" ? 40 : 25;
      return { provider: p, loading: false, models: filtered.slice(0, cap), more: Math.max(0, filtered.length - cap), hidden: l.models.length - all.length, error: l.error };
    });
  }, [lists, keyed, q]);

  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
    setQ("");
  };

  return (
    <div className="picker" ref={ref}>
      <button className="picker-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}>
        <span className="picker-name">{label.name}</span>
        {label.tags[0] && <TagChip tag={[...label.tags].sort((a, b) => TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b))[0]} />}
        <Icon name="chevronDown" size={12} />
      </button>
      {open && (
        <div className="picker-pop" role="dialog" aria-label="Choose a model">
          <label className="picker-search">
            <Icon name="search" size={14} />
            <span className="sr-only">Search models</span>
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models" />
          </label>
          <div className="picker-list">
            {(!q || "auto".includes(q.toLowerCase())) && (
              <button className={`picker-item${value === "auto" ? " on" : ""}`} onClick={() => pick("auto")}>
                <span className="picker-check">{value === "auto" && <Icon name="check" />}</span>
                <span className="picker-main">
                  <span className="picker-title">
                    Auto <span className="muted">picks a model for each message</span>
                  </span>
                  <span className="picker-tags">
                    <span className="tag tag-reasoning">routing</span>
                  </span>
                </span>
              </button>
            )}
            {sections.map((s) => (
              <div key={s.provider} className="picker-section">
                <div className="picker-head">
                  {PROVIDER_NAMES[s.provider]}
                  {s.provider !== "nvidia" && <span className="muted"> · your key</span>}
                </div>
                {s.loading && <div className="picker-note">Loading models…</div>}
                {s.error && !s.models.length && <div className="picker-note warn">{s.error}</div>}
                {s.models.map((m) => (
                  <button key={m.key} className={`picker-item${value === m.key ? " on" : ""}`} onClick={() => pick(m.key)}>
                    <span className="picker-check">{value === m.key && <Icon name="check" />}</span>
                    <span className="picker-main">
                      <span className="picker-title">
                        {m.name} <span className="muted">{m.maker}</span>
                      </span>
                      <span className="picker-tags">
                        {m.tags.map((t) => (
                          <TagChip key={t} tag={t} />
                        ))}
                        {m.context && <span className="muted small">{m.context} context</span>}
                      </span>
                    </span>
                    <HealthDot m={m} />
                  </button>
                ))}
                {s.more > 0 && <div className="picker-note">{s.more} more, search to find them</div>}
                {s.hidden > 0 && <div className="picker-note">{s.hidden} hidden because they are not responding</div>}
              </div>
            ))}
          </div>
          <div className="picker-foot">
            <span className="muted">Models come live from each provider</span>
            <button
              className="link-btn"
              onClick={() => {
                setOpen(false);
                onAddProvider();
              }}
            >
              Add a provider
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
