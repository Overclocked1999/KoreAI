import type { ProviderId } from "./catalog";
import type { Source } from "./stream";

export type Role = "user" | "assistant";

export type Attachment = {
  id: string;
  kind: "image" | "text";
  name: string;
  size: number;
  /** A data URL for images, the file's text for text files. */
  data: string;
};

export type ReplyMeta = {
  model?: string;
  provider?: string;
  tier?: string;
  reason?: string;
  firstTokenMs?: number;
  totalMs?: number;
  outTokens?: number;
  reasoningMs?: number;
};

export type Message = {
  id: string;
  parentId: string | null;
  role: Role;
  content: string;
  createdAt: number;
  reasoning?: string;
  attachments?: Attachment[];
  sources?: Source[];
  /** The model key this reply was asked of (auto or provider:id). */
  model?: string;
  meta?: ReplyMeta;
  error?: string;
  stopped?: boolean;
};

export type Chat = {
  id: string;
  title: string;
  /** Every message, as a tree: edits and regenerations are siblings. */
  messages: Record<string, Message>;
  /** The message at the end of the branch on screen. */
  leafId: string | null;
  createdAt: number;
  updatedAt: number;
  model: string;
  projectId?: string;
  pinned?: boolean;
};

export type Project = {
  id: string;
  name: string;
  instructions: string;
  color: string;
  files: Attachment[];
  createdAt: number;
};

export type Theme = "system" | "dark" | "light";

export type Settings = {
  theme: Theme;
  defaultModel: string;
  thinking: boolean;
  sendWith: "enter" | "ctrl-enter";
  /** Shown to every model as "about the user and how to answer". */
  instructions: string;
  keys: Partial<Record<ProviderId, string>>;
  searchProvider: "tavily" | "brave";
  searchKey: string;
};

export type Workspace = {
  version: 4;
  chats: Chat[];
  projects: Project[];
  settings: Settings;
  activeId: string | null;
};

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  defaultModel: "auto",
  thinking: false,
  sendWith: "enter",
  instructions: "",
  keys: {},
  searchProvider: "tavily",
  searchKey: "",
};

export const PROJECT_COLORS = ["#7dd3a8", "#f0b86e", "#9db0ff", "#e9a3c9", "#c4b5fd", "#7cc7d9"];
