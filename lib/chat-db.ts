import { convex } from "./db";
import { api } from "../convex/_generated/api";

export type ThreadRow = {
  id: number;
  title: string;
  created_at: number;
  updated_at: number;
};

export type MessageRow = {
  id: number;
  thread_id: number;
  role: "user" | "assistant" | "system";
  content: string;
  status: "pending" | "streaming" | "complete" | "error";
  answerable: number | null;
  confidence: string | null;
  citations_json: string | null;
  followups_json: string | null;
  prompt_version: string | null;
  error_message: string | null;
  created_at: number;
};

export type ParsedMessage = Omit<
  MessageRow,
  "citations_json" | "followups_json" | "answerable"
> & {
  answerable: boolean | null;
  citations: unknown[];
  followups: string[];
};

export async function createThread(title: string): Promise<number> {
  const now = Date.now();
  return convex.mutation(api.threads.createThread, {
    title: title || "New chat",
    created_at: now,
    updated_at: now,
  });
}

export async function listThreads(): Promise<ThreadRow[]> {
  const rows = await convex.query(api.threads.listThreads, {});
  return rows.map(toThreadRow);
}

export async function getThread(id: number): Promise<ThreadRow | null> {
  const row = await convex.query(api.threads.getThread, { numericId: id });
  return row ? toThreadRow(row) : null;
}

export async function renameThread(id: number, title: string): Promise<void> {
  await convex.mutation(api.threads.touchThread, {
    numericId: id,
    title,
    updated_at: Date.now(),
  });
}

export async function deleteThread(id: number): Promise<void> {
  await convex.mutation(api.threads.deleteThread, { numericId: id });
}

export async function touchThread(id: number, maybeTitle?: string): Promise<void> {
  await convex.mutation(api.threads.touchThread, {
    numericId: id,
    title: maybeTitle,
    updated_at: Date.now(),
  });
}

export async function appendMessage(args: {
  threadId: number;
  role: MessageRow["role"];
  content: string;
  status: MessageRow["status"];
  answerable?: boolean | null;
  confidence?: string | null;
  citations?: unknown;
  followups?: string[];
  promptVersion?: string;
  errorMessage?: string | null;
}): Promise<number> {
  return convex.mutation(api.messages.addMessage, {
    thread_id: args.threadId,
    role: args.role,
    content: args.content,
    status: args.status,
    answerable: args.answerable == null ? undefined : args.answerable ? 1 : 0,
    confidence: args.confidence ?? undefined,
    citations_json: args.citations ? JSON.stringify(args.citations) : undefined,
    followups_json: args.followups ? JSON.stringify(args.followups) : undefined,
    prompt_version: args.promptVersion ?? undefined,
    error_message: args.errorMessage ?? undefined,
    created_at: Date.now(),
  });
}

export async function getMessages(threadId: number): Promise<ParsedMessage[]> {
  const rows = await convex.query(api.messages.getMessages, {
    thread_id: threadId,
  });
  return rows.map(parseMessage);
}

export async function getRecentHistory(
  threadId: number,
  limit: number,
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  const rows = await convex.query(api.messages.getRecentHistory, {
    thread_id: threadId,
    limit,
  });
  return rows.map((m: { role: string; content: string }) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toThreadRow(r: {
  numericId: number;
  title: string;
  created_at: number;
  updated_at: number;
}): ThreadRow {
  return {
    id: r.numericId,
    title: r.title,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function parseMessage(r: {
  numericId: number;
  thread_id: number;
  role: string;
  content: string;
  status: string;
  answerable?: number;
  confidence?: string;
  citations_json?: string;
  followups_json?: string;
  prompt_version?: string;
  error_message?: string;
  created_at: number;
}): ParsedMessage {
  return {
    id: r.numericId,
    thread_id: r.thread_id,
    role: r.role as MessageRow["role"],
    content: r.content,
    status: r.status as MessageRow["status"],
    answerable:
      r.answerable == null ? null : r.answerable === 1,
    confidence: r.confidence ?? null,
    citations: r.citations_json ? JSON.parse(r.citations_json) : [],
    followups: r.followups_json ? JSON.parse(r.followups_json) : [],
    prompt_version: r.prompt_version ?? null,
    error_message: r.error_message ?? null,
    created_at: r.created_at,
  };
}
