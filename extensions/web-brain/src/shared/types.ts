// ─── Core domain types matching the HTTP contract ───────────────────────────

export type CaptureMode = "cloud" | "local";

export interface Capture {
  url: string;
  title: string;
  text: string;
  highlights?: string[];
  note?: string;
  capturedAt: number; // ms epoch
  mode: CaptureMode;
  compressed?: string;
}

export interface CaptureResponse {
  ok: true;
  documentId: number;
  deduped: boolean;
  dropped: boolean;
  redactionCount: number;
}

export interface CaptureErrorResponse {
  ok: false;
  error: string;
}

export interface SearchResult {
  chunkId: number;
  documentId: number;
  url: string;
  title: string;
  tier: string;
  capturedAt: number;
  excerpt: string;
  score: number;
}

export interface SearchResponse {
  results: SearchResult[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface Citation {
  url: string;
  title: string;
  tier: string;
  capturedAt: number;
  quote: string;
  whyRelevant: string;
}

export interface ChatResponse {
  answerable: boolean;
  answer: string;
  citations: Citation[];
  confidence: "high" | "medium" | "low" | "none";
  followups: string[];
}

// ─── Settings ────────────────────────────────────────────────────────────────

export interface Settings {
  baseUrl: string;
  token: string;
  mode: CaptureMode;
  paused: boolean;
  denylist: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: "http://localhost:3000",
  token: "",
  mode: "cloud",
  paused: false,
  denylist: [],
};

// ─── IndexedDB buffered capture ───────────────────────────────────────────────

export interface BufferedCapture extends Capture {
  id?: number; // autoincrement IDB key
  queuedAt: number;
  retries: number;
}

// ─── Message passing between content scripts and background ──────────────────

export type ContentMessage =
  | { type: "CAPTURE"; capture: Omit<Capture, "mode" | "capturedAt"> }
  | { type: "SAVE_PAGE_CMD"; note?: string };

export type BackgroundMessage =
  | { type: "SEARCH"; query: string; limit?: number }
  | { type: "CHAT"; question: string; history?: ChatMessage[] }
  | { type: "GET_SETTINGS" }
  | { type: "SET_SETTINGS"; partial: Partial<Settings> }
  | { type: "GET_QUEUE_COUNT" };

export type BackgroundResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
