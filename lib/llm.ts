import "./local-mode";
import { LOCAL_MODE, LOCAL_LLM_MODEL, LOCAL_LLM_URL } from "./constants";
import { SubmitAnswerSchema, type SubmitAnswer } from "./citations";
import { callAnthropic, type ChatHistory } from "./anthropic";

export type { ChatHistory } from "./anthropic";

export type LLMResult = { raw: SubmitAnswer | null; rawText: string };

/**
 * Single LLM call site for grounded answers. Routes to a local OpenAI-compatible
 * server (LM Studio / Ollama) under LOCAL_MODE, or Anthropic in cloud mode.
 * Both force the submit_answer tool and return the parsed SubmitAnswer (or null
 * + rawText when the model failed to produce a valid structured answer).
 */
export async function callLLM(
  systemPrompt: string,
  userTurn: string,
  history: ChatHistory = [],
): Promise<LLMResult> {
  if (!LOCAL_MODE) return callAnthropic(systemPrompt, userTurn, history);
  return callLocal(systemPrompt, userTurn, history);
}

// JSON-in-content instead of native function-calling. In the LM Studio + qwen
// build on hand, forced tool_calls come back empty (the model burns the turn in
// its hidden reasoning channel and emits nothing), so we instruct a bare JSON
// object and parse it out of message.content. The reasoning tokens live in a
// separate channel and never pollute content — we just need enough max_tokens
// for the (sometimes heavy) reasoning to finish AND the JSON to emit.
const LOCAL_JSON_INSTRUCTION = `OUTPUT FORMAT — IMPORTANT:
Ignore any instruction above about calling a tool. Instead respond with ONLY a single JSON object and nothing else (no prose, no markdown fences). Shape:
{
  "answerable": boolean,
  "answer": string,
  "citations": [ { "sourceId": string, "quote": string, "whyRelevant": string } ],
  "confidence": "high" | "medium" | "low" | "none",
  "followups": string[]
}
Every "quote" must appear verbatim in the <source> it cites. If the context can't answer, set "answerable": false with empty citations.`;

// Headroom for qwen-style reasoning (often 1-4k tokens) plus the JSON answer.
// Hard synthesis queries can reason past 4k, so we give generous room; the 16K
// context window leaves space alongside an ~8k-token retrieval prompt.
const LOCAL_MAX_TOKENS = 6000;

type ChatMessage = {
  content: string | null;
  tool_calls?: Array<{ function?: { arguments?: string } }>;
};

async function callLocal(
  systemPrompt: string,
  userTurn: string,
  history: ChatHistory,
): Promise<LLMResult> {
  const res = await fetch(`${LOCAL_LLM_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: LOCAL_LLM_MODEL,
      temperature: 0,
      max_tokens: LOCAL_MAX_TOKENS,
      messages: [
        { role: "system", content: `${systemPrompt}\n\n${LOCAL_JSON_INSTRUCTION}` },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: userTurn },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`local llm ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }

  const json = (await res.json()) as { choices?: Array<{ message?: ChatMessage }> };
  const message = json.choices?.[0]?.message;
  if (!message) return { raw: null, rawText: "" };

  // Primary: JSON in content. Secondary: a tool_call argument blob, in case a
  // future local model does emit one.
  const candidates: string[] = [];
  if (typeof message.content === "string" && message.content.trim()) {
    candidates.push(message.content);
  }
  const toolArgs = message.tool_calls?.[0]?.function?.arguments;
  if (toolArgs) candidates.push(toolArgs);

  for (const c of candidates) {
    const obj = tryParseJson(c);
    if (obj) {
      const parsed = SubmitAnswerSchema.safeParse(obj);
      if (parsed.success) return { raw: parsed.data, rawText: "" };
    }
  }

  return { raw: null, rawText: (message.content ?? toolArgs ?? "").toString() };
}

// Local models wrap JSON in ```json fences or prepend reasoning. Pull the first
// balanced {...} object out and parse it.
function tryParseJson(s: string): unknown | null {
  const trimmed = s.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const direct = safeJson(trimmed);
  if (direct !== undefined) return direct;
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const obj = safeJson(trimmed.slice(start, end + 1));
    if (obj !== undefined) return obj;
  }
  return null;
}

function safeJson(s: string): unknown | undefined {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}
