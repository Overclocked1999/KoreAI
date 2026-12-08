/**
 * Prompt classifier for Auto routing.
 *
 * Only the latest user message is classified, so a long conversation does not
 * drift into the Heavy tier. Every keyword is matched on word boundaries:
 * "capital" is not "api", "trust" is not "rust", "latest" is not "test".
 */

export type Tier = "light" | "medium" | "heavy";
export type TierRequest = Tier | "auto";

export type Classification = { tier: Tier; reason: string };

type ChatLike = { role: string; content: string };

const words = (list: string[]) => new RegExp(`\\b(?:${list.join("|")})\\b`, "i");

const HEAVY = words([
  "entire (?:project|codebase|repo(?:sitory)?)",
  "whole (?:project|codebase|repo(?:sitory)?)",
  "large codebase",
  "multiple files",
  "system design",
  "architect(?:ure)?",
  "migrat(?:e|ion)",
  "security audit",
  "audit",
  "full[- ]stack",
  "step[- ]by[- ]step",
  "in depth",
  "thorough(?:ly)?",
  "trade[- ]?offs?",
  "prove",
  "derive",
]);

const CODE = words([
  "function",
  "class",
  "import",
  "export",
  "stack ?trace",
  "traceback",
  "exception",
  "typescript",
  "javascript",
  "python",
  "rust",
  "golang",
  "java",
  "c\\+\\+",
  "c#",
  "sql",
  "react",
  "next\\.js",
  "api",
  "endpoint",
  "regex",
  "repo(?:sitory)?",
  "codebase",
  "compile[rd]?",
  "bug",
  "debug(?:ging)?",
  "refactor",
  "code review",
  "unit tests?",
  "algorithm",
  "implement",
  "script",
  "docker(?:file)?",
  "kubernetes",
]);

const GREETING = /^(?:hi|hello|hey|yo|thanks|thank you|ok(?:ay)?|cool|nice)[\s!.?]*$/i;
const ARITHMETIC = /^[\d\s+\-*/().,^%=x?]+$/i;
const CODE_FENCE = /```|^\s{4,}\S/m;

export function lastUserText(messages: ChatLike[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return String(messages[i].content ?? "").trim();
  }
  return "";
}

export function classifyText(text: string): Classification {
  const t = text.trim();
  const chars = t.length;
  const wordCount = t ? t.split(/\s+/).length : 0;

  if (!t) return { tier: "light", reason: "empty prompt" };
  if (GREETING.test(t)) return { tier: "light", reason: "greeting" };
  if (ARITHMETIC.test(t)) return { tier: "light", reason: "arithmetic" };

  if (chars > 6000 || wordCount > 1000) return { tier: "heavy", reason: "long prompt" };
  if (HEAVY.test(t)) return { tier: "heavy", reason: "deep task" };

  if (CODE_FENCE.test(t)) return { tier: "medium", reason: "code block" };
  if (CODE.test(t)) return { tier: "medium", reason: "code topic" };
  if (chars > 1200 || wordCount > 220) return { tier: "medium", reason: "detailed prompt" };

  return { tier: "light", reason: "short question" };
}

export function classifyPrompt(messages: ChatLike[]): Classification {
  return classifyText(lastUserText(messages));
}

export function resolveTier(requested: unknown, messages: ChatLike[]): Classification {
  const value = String(requested ?? "auto").toLowerCase();
  if (value === "light" || value === "medium" || value === "heavy") {
    return { tier: value, reason: "manual" };
  }
  return classifyPrompt(messages);
}
