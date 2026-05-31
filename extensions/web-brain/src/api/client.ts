import type {
  Capture,
  CaptureResponse,
  ChatMessage,
  ChatResponse,
  SearchResponse,
} from "../shared/types";
import { getSettings } from "../shared/storage";
import { logger } from "../shared/logger";

// ─── Typed errors ────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class AuthError extends ApiError {
  constructor() {
    super(401, "Token invalid or expired — reconnect in Settings.");
    this.name = "AuthError";
  }
}

// ─── Base fetch ──────────────────────────────────────────────────────────────

async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const { baseUrl, token } = await getSettings();
  const url = `${baseUrl.replace(/\/$/, "")}${path}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch (err) {
    throw new ApiError(0, `Network error: ${(err as Error).message}`);
  }

  if (res.status === 401) throw new AuthError();
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new ApiError(res.status, body);
  }

  return res.json() as Promise<T>;
}

// ─── API methods ─────────────────────────────────────────────────────────────

export async function captureApi(
  capture: Capture
): Promise<CaptureResponse> {
  logger.debug("capture POST", capture.url);
  const res = await apiFetch<CaptureResponse | { ok: false; error: string }>(
    "/api/webbrain/capture",
    { method: "POST", body: JSON.stringify(capture) }
  );
  if (!res.ok) throw new ApiError(200, (res as { ok: false; error: string }).error);
  return res as CaptureResponse;
}

export async function searchApi(
  query: string,
  limit = 8
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return apiFetch<SearchResponse>(`/api/webbrain/search?${params}`);
}

export async function chatApi(
  question: string,
  history: ChatMessage[] = []
): Promise<ChatResponse> {
  return apiFetch<ChatResponse>("/api/webbrain/chat", {
    method: "POST",
    body: JSON.stringify({ question, history }),
  });
}
