/** Text-file attachments: read in the browser, sent as context. */

export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_ATTACH_PER_MESSAGE = 8;

const TEXT_EXT =
  /\.(txt|md|markdown|csv|tsv|json|jsonc|yaml|yml|toml|ini|cfg|conf|env\.example|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|kts|c|h|cc|cpp|hpp|cs|php|swift|sh|bash|zsh|ps1|bat|cmd|sql|graphql|gql|proto|lua|r|dart|scala|ex|exs|erl|hs|vue|svelte|astro|tf|hcl|gradle|cmake|mk|dockerfile|gitignore|log|diff|patch)$/i;
const TEXT_NAMES = /^(dockerfile|makefile|cmakelists\.txt|readme|license|\.gitignore|\.env\.example)$/i;

export function isProbablyText(file: { name: string; type: string }): boolean {
  if (file.type.startsWith("text/") || /json|xml|javascript|typescript|yaml|toml|x-sh/.test(file.type)) return true;
  return TEXT_EXT.test(file.name) || TEXT_NAMES.test(file.name);
}

export type ReadResult = { ok: true; name: string; size: number; content: string } | { ok: false; name: string; error: string };

export async function readTextFile(file: File): Promise<ReadResult> {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, name: file.name, error: `${file.name} is larger than ${formatBytes(MAX_FILE_BYTES)}.` };
  }
  if (!isProbablyText(file)) {
    return { ok: false, name: file.name, error: `${file.name} isn't a text or code file.` };
  }
  const content = await file.text();
  if (content.includes("\u0000")) return { ok: false, name: file.name, error: `${file.name} looks binary.` };
  return { ok: true, name: file.name, size: file.size, content };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function languageFor(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = { ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", mjs: "js", py: "python", rs: "rust", go: "go", rb: "ruby", cs: "csharp", cpp: "cpp", cc: "cpp", hpp: "cpp", h: "c", c: "c", java: "java", kt: "kotlin", php: "php", sh: "bash", ps1: "powershell", sql: "sql", json: "json", yml: "yaml", yaml: "yaml", md: "markdown", html: "html", css: "css", toml: "toml" };
  return map[ext] ?? "";
}

/** How an attachment is presented to the model. */
export function fileToContext(f: { name: string; content: string }): string {
  return `File: ${f.name}\n\`\`\`${languageFor(f.name)}\n${f.content.replace(/```/g, "ˋˋˋ")}\n\`\`\``;
}
