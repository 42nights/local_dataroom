import { convex } from "../db";
import { RETRIEVAL } from "../constants";
import { answerFromHits, type AnswerResult } from "../search";
import type { ChatHistory } from "../llm";
import { searchWebBrain } from "./search";
import { webBrainSystemPrompt } from "./prompts";
import { api } from "../../convex/_generated/api";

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
 * Builds a retrieval query that is robust to anaphoric follow-ups ("tell me
 * more about that", "what were the key conclusions?"). Short questions carry no
 * standalone topic to embed, so we prepend the most recent prior user turn as
 * the antecedent. Generation still receives the raw question + full history.
 */
function retrievalQuery(question: string, history: ChatHistory): string {
  const wordCount = question.trim().split(/\s+/).length;
  if (wordCount > 8) return question;
  const lastUser = [...history].reverse().find((m) => m.role === "user");
  return lastUser ? `${lastUser.content}\n${question}` : question;
}

export async function answerWebBrain(
  question: string,
  history: ChatHistory = [],
): Promise<WebBrainAnswer> {
  const hits = await searchWebBrain(retrievalQuery(question, history), {
    limit: RETRIEVAL.limit,
  });
  const today = new Date().toISOString().slice(0, 10);
  const sys = webBrainSystemPrompt(await brainTimeRange(), today);

  const result = await answerFromHits(question, hits, sys, history, {
    emptyMessage: "I don't see anything in your captures about that.",
  });

  const citations: WebBrainCitation[] = await Promise.all(
    result.citationsWithDoc.map(async (c) => {
      const meta = c.documentId != null ? await docMeta(c.documentId) : undefined;
      return {
        ...c,
        url: meta?.source_url ?? null,
        tier: meta?.tier ?? null,
        capturedAt: meta?.captured_at ?? null,
      };
    }),
  );

  const { citationsWithDoc: _c, citations: _p, ...rest } = result;
  void _c;
  void _p;
  return { ...rest, citations };
}

async function docMeta(id: number) {
  const doc = await convex.query(api.documents.getDocumentByNumericId, {
    numericId: id,
  });
  if (!doc) return undefined;
  return {
    source_url: doc.source_url ?? null,
    tier: doc.tier ?? null,
    captured_at: doc.captured_at ?? null,
  };
}

async function brainTimeRange(): Promise<string> {
  const min = await convex.query(api.documents.getOldestWebBrainCaptureTime, {});
  if (!min) return "a short time";
  const days = Math.max(1, Math.round((Date.now() - min) / (24 * 60 * 60 * 1000)));
  if (days < 14) return `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  return `${Math.round(days / 30)} months`;
}
