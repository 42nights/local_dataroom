import { db } from "../db";
import { RETRIEVAL } from "../constants";
import { answerFromHits, type AnswerResult } from "../search";
import type { ChatHistory } from "../llm";
import { searchWebBrain } from "./search";
import { webBrainSystemPrompt } from "./prompts";

export type WebBrainCitation = AnswerResult["citationsWithDoc"][number] & {
  url: string | null;
  tier: string | null;
  capturedAt: number | null;
};

export type WebBrainAnswer = Omit<
  AnswerResult,
  "citationsWithDoc" | "citations"
> & { citations: WebBrainCitation[] };

export type WebBrainChatWire = {
  answerable: boolean;
  answer: string;
  citations: Array<{
    url: string | null;
    title?: string;
    tier: string | null;
    capturedAt: number | null;
    quote: string;
    whyRelevant: string;
  }>;
  confidence: "high" | "medium" | "low" | "none";
  followups: string[];
};

/** The shared HTTP response shape for both the extension and dashboard chat. */
export function toWire(r: WebBrainAnswer): WebBrainChatWire {
  return {
    answerable: r.answerable,
    answer: r.answer,
    citations: r.citations.map((c) => ({
      url: c.url,
      title: c.title,
      tier: c.tier,
      capturedAt: c.capturedAt,
      quote: c.quote,
      whyRelevant: c.whyRelevant,
    })),
    confidence: r.confidence,
    followups: r.followups,
  };
}

/**
 * RAG chat over the brain. Retrieves web_brain captures (tier-aware), then runs
 * the dataroom's exact grounded-answer pipeline (answerFromHits → callLLM →
 * validateCitations → grounding retry) with the Web Brain system prompt, and
 * enriches each surviving citation with its url + tier + capture date.
 */
export async function answerWebBrain(
  question: string,
  history: ChatHistory = [],
): Promise<WebBrainAnswer> {
  const hits = await searchWebBrain(question, { limit: RETRIEVAL.limit });
  const today = new Date().toISOString().slice(0, 10);
  const sys = webBrainSystemPrompt(brainTimeRange(), today);

  const result = await answerFromHits(question, hits, sys, history, {
    emptyMessage: "I don't see anything in your captures about that.",
  });

  const citations: WebBrainCitation[] = result.citationsWithDoc.map((c) => {
    const meta = c.documentId != null ? docMeta(c.documentId) : undefined;
    return {
      ...c,
      url: meta?.source_url ?? null,
      tier: meta?.tier ?? null,
      capturedAt: meta?.captured_at ?? null,
    };
  });

  // Drop the un-enriched citation shapes; expose the web-brain one.
  const { citationsWithDoc: _c, citations: _p, ...rest } = result;
  void _c;
  void _p;
  return { ...rest, citations };
}

function docMeta(id: number):
  | { source_url: string | null; tier: string | null; captured_at: number | null }
  | undefined {
  return db
    .prepare(`SELECT source_url, tier, captured_at FROM documents WHERE id = ?`)
    .get(id) as
    | { source_url: string | null; tier: string | null; captured_at: number | null }
    | undefined;
}

// "you've been capturing for ~N weeks" — derived from the oldest capture.
function brainTimeRange(): string {
  const row = db
    .prepare(
      `SELECT MIN(captured_at) AS min FROM documents
       WHERE source='web_brain' AND captured_at IS NOT NULL`,
    )
    .get() as { min: number | null };
  if (!row?.min) return "a short time";
  const days = Math.max(1, Math.round((Date.now() - row.min) / (24 * 60 * 60 * 1000)));
  if (days < 14) return `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  return `${Math.round(days / 30)} months`;
}
