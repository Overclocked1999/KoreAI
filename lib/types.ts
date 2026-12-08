import type { TierRequest } from "./classify";

export type ModelTier = TierRequest;
export type Role = "user" | "assistant";

export type ReplyMeta = {
  model?: string;
  tier?: string;
  reason?: string;
  key?: "own" | "server";
  firstTokenMs?: number;
  totalMs?: number;
  tokens?: number;
  tokensEstimated?: boolean;
};

export type Message = {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  error?: boolean;
  stopped?: boolean;
  reasoning?: string;
  attachments?: string[];
  meta?: ReplyMeta;
};

export type Chat = {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  model: ModelTier;
  pinned?: boolean;
  archived?: boolean;
  projectId?: string;
};

export type Memory = { id: string; text: string; createdAt: number };

export type Project = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  color: string;
  createdAt: number;
};

export type FileItem = {
  id: string;
  name: string;
  size: number;
  content: string;
  createdAt: number;
};

export type Settings = {
  apiKey: string;
  defaultTier: ModelTier;
  thinking: boolean;
  showReasoning: boolean;
  temperature: number | null;
  memoryEnabled: boolean;
  sendWith: "enter" | "ctrl-enter";
  displayName: string;
};

export type Workspace = {
  version: 3;
  chats: Chat[];
  memories: Memory[];
  projects: Project[];
  files: FileItem[];
  settings: Settings;
  activeId: string;
};

export type Tab = "chat" | "projects" | "memory" | "files" | "settings";

export const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  defaultTier: "auto",
  thinking: false,
  showReasoning: true,
  temperature: null,
  memoryEnabled: true,
  sendWith: "enter",
  displayName: "",
};

export const PROJECT_COLORS = ["#7dd3fc", "#86efac", "#fcd34d", "#f9a8d4", "#c4b5fd", "#fca5a5"];
