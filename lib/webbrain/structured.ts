import "../local-mode";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import {
  GENERATION_MODEL,
  LOCAL_MODE,
  LOCAL_LLM_URL,
  LOCAL_LLM_MODEL,
} from "../constants";

/**
 * Generic structured-output LLM call for Web Brain.
 *
 * The dataroom's existing callLLM/callAnthropic is hard-wired to the
 * `submit_answer` tool (grounded Q&A). Web Brain needs two OTHER structured
 * shapes — single-capture compression and tier consolidation — so this is the
 * one extra structured call site. It mirrors callLLM's cloud/local routing:
 *   - cloud  → Anthropic forced tool_use, parsed by the caller's Zod schema
 *   - local  → LM Studio / Ollama JSON-in-content (the local build's forced
 *              tool_calls come back empty, so we instruct a bare JSON object)
 */

export type StructuredTool = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  /**
   * A concrete example of the JSON to emit, used for the LOCAL (LM Studio /
   * Ollama) path. Small local models follow a filled-in example far more
   * reliably than a raw JSON Schema — same lesson as llm.ts's
   * LOCAL_JSON_INSTRUCTION. Ignored in cloud mode (Anthropic uses the schema).
   */
  jsonExample?: string;
};

export type StructuredResult<T> = { data: T | null; rawText: string };

let _client: Anthropic | null = null;
function client(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  if (!_client) _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return _client;
}

export async function callStructured<T>(args: {
  system: string;
  user: string;
  tool: StructuredTool;
  schema: z.ZodType<T>;
  model?: string;
  maxTokens?: number;
}): Promise<StructuredResult<T>> {
  return LOCAL_MODE ? callLocal(args) : callCloud(args);
}

async function callCloud<T>(args: {
  system: string;
  user: string;
  tool: StructuredTool;
  schema: z.ZodType<T>;
  model?: string;
  maxTokens?: number;
}): Promise<StructuredResult<T>> {
  const res = await client().messages.create({
    model: args.model ?? GENERATION_MODEL,
    max_tokens: args.maxTokens ?? 2000,
    system: args.system,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tools: [args.tool as any],
    tool_choice: { type: "tool", name: args.tool.name },
    messages: [{ role: "user", content: args.user }],
  });
  const block = res.content.find((b) => b.type === "tool_use") as
    | { type: "tool_use"; input: unknown }
    | undefined;
  if (!block) {
    const text = res.content
      .map((b) => ("text" in b && typeof b.text === "string" ? b.text : ""))
      .filter(Boolean)
      .join("\n");
    return { data: null, rawText: text };
  }
  const parsed = args.schema.safeParse(block.input);
  return parsed.success
    ? { data: parsed.data, rawText: "" }
    : { data: null, rawText: JSON.stringify(block.input) };
}

// qwen-style local models spend 1-4k tokens in a hidden reasoning channel
// BEFORE emitting the JSON. A small cloud-sized maxTokens (e.g. 2500) gets
// fully consumed by reasoning and the model emits empty content. So the local
// path ignores the caller's cloud budget and always gives generous headroom.
const LOCAL_MAX_TOKENS = 8000;

async function callLocal<T>(args: {
  system: string;
  user: string;
  tool: StructuredTool;
  schema: z.ZodType<T>;
  maxTokens?: number;
}): Promise<StructuredResult<T>> {
  const shape = args.tool.jsonExample
    ? `like this example (same keys, your own values):\n${args.tool.jsonExample}`
    : `matching this JSON Schema:\n${JSON.stringify(args.tool.input_schema)}`;
  const instruction =
    `OUTPUT FORMAT — IMPORTANT:\nIgnore any instruction about calling a tool. Respond with ONLY a single JSON ` +
    `object and nothing else (no prose, no markdown fences) ${shape}`;
  const res = await fetch(`${LOCAL_LLM_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: LOCAL_LLM_MODEL,
      temperature: 0,
      max_tokens: Math.max(args.maxTokens ?? 0, LOCAL_MAX_TOKENS),
      messages: [
        { role: "system", content: `${args.system}\n\n${instruction}` },
        { role: "user", content: args.user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`local llm ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; tool_calls?: Array<{ function?: { arguments?: string } }> };
    }>;
  };
  const msg = json.choices?.[0]?.message;
  const candidates: string[] = [];
  if (typeof msg?.content === "string" && msg.content.trim()) candidates.push(msg.content);
  const toolArgs = msg?.tool_calls?.[0]?.function?.arguments;
  if (toolArgs) candidates.push(toolArgs);
  for (const c of candidates) {
    const obj = extractJson(c);
    if (obj !== undefined) {
      const parsed = args.schema.safeParse(obj);
      if (parsed.success) return { data: parsed.data, rawText: "" };
    }
  }
  return { data: null, rawText: (msg?.content ?? toolArgs ?? "").toString() };
}

// Local models wrap JSON in ```json fences or prepend reasoning. Pull the
// first balanced {...} object out and parse it.
function extractJson(s: string): unknown | undefined {
  const trimmed = s.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const direct = safeJson(trimmed);
  if (direct !== undefined) return direct;
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) return safeJson(trimmed.slice(start, end + 1));
  return undefined;
}

function safeJson(s: string): unknown | undefined {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}
