"use client";

import { memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { artifactTitle, isArtifact, PREVIEW_LANGS, type Artifact } from "@/lib/artifacts";
import { Icon } from "./icons";
import { copyText } from "./ui";

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return "";
}

function CodeBlock({ lang, children }: { lang: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const code = textOf(children).replace(/\n$/, "");
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{lang || "text"}</span>
        <button
          type="button"
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }
          }}
        >
          <Icon name={copied ? "check" : "copy"} size={13} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code className={`hljs${lang ? ` language-${lang}` : ""}`}>{children}</code>
      </pre>
    </div>
  );
}

function ArtifactCard({ artifact, active, streaming, onOpen }: { artifact: Artifact; active: boolean; streaming: boolean; onOpen: () => void }) {
  const lines = artifact.code.split("\n").length;
  return (
    <button type="button" className={`artifact-card${active ? " active" : ""}`} onClick={onOpen}>
      <span className="artifact-icon">
        <Icon name={artifact.previewable ? "eye" : "code"} size={18} />
      </span>
      <span className="artifact-text">
        <span className="artifact-title">{artifact.title}</span>
        <span className="artifact-sub">
          {streaming ? "Writing…" : `${artifact.lang || "text"} · ${lines} line${lines === 1 ? "" : "s"}`}
          {active ? " · open" : ""}
        </span>
      </span>
    </button>
  );
}

type Props = {
  text: string;
  streaming?: boolean;
  /** Turn large code blocks into cards that open the side panel. */
  onOpenArtifact?: (a: Artifact) => void;
  activeArtifact?: string | null;
};

function MarkdownImpl({ text, streaming = false, onOpenArtifact, activeArtifact }: Props) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => {
            const child = Array.isArray(children) ? children[0] : children;
            const props = (child as { props?: { className?: string; children?: ReactNode } })?.props ?? {};
            const lang = /language-([\w+#.-]+)/.exec(props.className ?? "")?.[1] ?? "";
            const code = textOf(props.children).replace(/\n$/, "");
            if (onOpenArtifact && isArtifact(lang, code)) {
              const l = lang.toLowerCase();
              const a: Artifact = { title: artifactTitle(lang, code), lang: l, code, previewable: PREVIEW_LANGS.has(l) };
              return <ArtifactCard artifact={a} streaming={streaming} active={activeArtifact === `${a.title}|${a.lang}`} onOpen={() => onOpenArtifact(a)} />;
            }
            return <CodeBlock lang={lang}>{props.children}</CodeBlock>;
          },
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="table-wrap">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownImpl);
