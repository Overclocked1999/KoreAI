/**
 * Artifacts: code blocks big or visual enough to deserve the side panel.
 * HTML, SVG and Mermaid get a live preview; anything 15+ lines gets a card.
 */

export type Artifact = { title: string; lang: string; code: string; previewable: boolean };

const EXT: Record<string, string> = {
  python: "py", py: "py", javascript: "js", js: "js", typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
  html: "html", css: "css", json: "json", rust: "rs", go: "go", java: "java", c: "c", cpp: "cpp", "c++": "cpp",
  csharp: "cs", cs: "cs", ruby: "rb", php: "php", bash: "sh", sh: "sh", shell: "sh", zsh: "sh", powershell: "ps1",
  sql: "sql", yaml: "yaml", yml: "yaml", toml: "toml", markdown: "md", md: "md", svg: "svg", mermaid: "mmd",
  kotlin: "kt", swift: "swift", lua: "lua", dockerfile: "Dockerfile", hcl: "tf", terraform: "tf", xml: "xml",
};

export const PREVIEW_LANGS = new Set(["html", "svg", "mermaid", "markdown", "md"]);
export const MIN_LINES = 15;

export function isArtifact(lang: string, code: string): boolean {
  const l = lang.toLowerCase();
  if (l === "html" || l === "svg" || l === "mermaid") return code.trim().length > 0;
  return code.split("\n").length >= MIN_LINES;
}

/** A file name from the first-line comment the system prompt asks for, else a sensible default. */
export function artifactTitle(lang: string, code: string): string {
  const first = code.split("\n", 1)[0].trim();
  const m = /^(?:\/\/|#|--|;|<!--|\/\*)\s*([\w./-]+\.[\w]+)\s*(?:-->|\*\/)?\s*$/.exec(first);
  if (m) return m[1].split("/").pop()!;
  const l = lang.toLowerCase();
  if (l === "dockerfile") return "Dockerfile";
  const ext = EXT[l];
  const base = l === "html" ? "page" : l === "svg" ? "image" : l === "mermaid" ? "diagram" : "snippet";
  return ext ? `${base}.${ext}` : base;
}

/** All fenced code blocks of a message, in order (```lang or ~~~lang). */
export function codeBlocks(markdown: string): { lang: string; code: string }[] {
  const out: { lang: string; code: string }[] = [];
  const re = /^( {0,3})(`{3,}|~{3,})[ \t]*([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:^ {0,3}\2[`~]*[ \t]*$|(?![\s\S]))/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown))) {
    out.push({ lang: m[3] ?? "", code: m[4].replace(/\n$/, "") });
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

export function artifactsOf(markdown: string): Artifact[] {
  return codeBlocks(markdown)
    .filter((b) => isArtifact(b.lang, b.code))
    .map((b) => ({ title: artifactTitle(b.lang, b.code), lang: b.lang.toLowerCase(), code: b.code, previewable: PREVIEW_LANGS.has(b.lang.toLowerCase()) }));
}

/** The HTML document shown in the sandboxed preview frame. */
export function previewDocument(a: Pick<Artifact, "lang" | "code">, dark: boolean): string {
  const bg = dark ? "#0f1115" : "#ffffff";
  const fg = dark ? "#e7e9ee" : "#16181d";
  if (a.lang === "html") return /<html[\s>]/i.test(a.code) ? a.code : `<!doctype html><html><head><meta charset="utf-8"></head><body>${a.code}</body></html>`;
  if (a.lang === "svg") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:${bg}}body{display:grid;place-items:center}svg{max-width:100%;max-height:100vh}</style></head><body>${a.code}</body></html>`;
  }
  if (a.lang === "mermaid") {
    const escaped = a.code.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:${bg};color:${fg};font-family:system-ui,sans-serif}body{padding:24px;display:flex;justify-content:center}</style></head><body><pre class="mermaid">${escaped}</pre><script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";mermaid.initialize({startOnLoad:true,theme:${dark ? '"dark"' : '"default"'},securityLevel:"strict"});</script></body></html>`;
  }
  return "";
}
