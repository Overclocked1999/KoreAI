"use client";

import { useEffect, useState } from "react";
import { previewDocument, type Artifact } from "@/lib/artifacts";
import { Icon } from "./icons";
import { Markdown } from "./Markdown";
import { copyText, downloadText } from "./ui";

type Props = {
  artifact: Artifact;
  live: boolean;
  dark: boolean;
  onClose: () => void;
};

export function ArtifactPanel({ artifact, live, dark, onClose }: Props) {
  const [tab, setTab] = useState<"code" | "preview">(artifact.previewable && !live ? "preview" : "code");
  const [copied, setCopied] = useState(false);
  const [frameDoc, setFrameDoc] = useState("");

  // Re-render the preview when the code settles, not on every token.
  useEffect(() => {
    if (!artifact.previewable || artifact.lang === "markdown" || artifact.lang === "md") return;
    const t = setTimeout(() => setFrameDoc(previewDocument(artifact, dark)), live ? 800 : 0);
    return () => clearTimeout(t);
  }, [artifact, dark, live]);

  const isMd = artifact.lang === "markdown" || artifact.lang === "md";
  const lines = artifact.code.split("\n").length;

  return (
    <section className="artifact-panel" aria-label={`Artifact: ${artifact.title}`}>
      <header className="ap-head">
        <div className="ap-title">
          <strong>{artifact.title}</strong>
          <span className="muted">
            {artifact.lang || "text"} · {lines} lines{live ? " · writing" : ""}
          </span>
        </div>
        {artifact.previewable && (
          <div className="seg" role="tablist" aria-label="View">
            <button role="tab" aria-selected={tab === "code"} className={tab === "code" ? "on" : ""} onClick={() => setTab("code")}>
              Code
            </button>
            <button role="tab" aria-selected={tab === "preview"} className={tab === "preview" ? "on" : ""} onClick={() => setTab("preview")}>
              Preview
            </button>
          </div>
        )}
        <div className="ap-actions">
          <button
            className="icon-btn"
            aria-label="Copy code"
            title="Copy"
            onClick={async () => {
              if (await copyText(artifact.code)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }
            }}
          >
            <Icon name={copied ? "check" : "copy"} />
          </button>
          <button className="icon-btn" aria-label="Download" title="Download" onClick={() => downloadText(artifact.title, artifact.code)}>
            <Icon name="download" />
          </button>
          <button className="icon-btn" aria-label="Close panel" title="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
      </header>
      <div className="ap-body">
        {tab === "preview" && artifact.previewable ? (
          isMd ? (
            <div className="ap-md">
              <Markdown text={artifact.code} />
            </div>
          ) : (
            <iframe
              className="ap-frame"
              title={`Preview of ${artifact.title}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={frameDoc}
            />
          )
        ) : (
          <div className="ap-code">
            <Markdown text={"````" + (artifact.lang || "") + "\n" + artifact.code + "\n````"} />
          </div>
        )}
      </div>
    </section>
  );
}
