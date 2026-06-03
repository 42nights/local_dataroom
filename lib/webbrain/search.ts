import { convex } from "../db";
import { embedOne } from "../embeddings";
import { api } from "../../convex/_generated/api";
import type { SearchHit } from "../vector";

export type WebBrainHit = SearchHit & {
  url: string | null;
  tier: string | null;
  capturedAt: number | null;
  excerpt: string;
};

const DAY = 24 * 60 * 60 * 1000;
const TIER_BOOST: Record<string, number> = {
  realtime: 1.0,
  daily: 1.05,
  weekly: 1.08,
  monthly: 1.1,
};

export async function searchWebBrain(
  query: string,
  opts: { limit?: number } = {},
): Promise<WebBrainHit[]> {
  const limit = opts.limit ?? 8;
  const qVec = await embedOne(query);

  const raw = await convex.action(api.chunks.searchWebBrainChunks, {
    embedding: Array.from(qVec),
    k: limit * 3, // oversample for re-ranking
  });

  const now = Date.now();
  type RawHit = {
    numericId: number;
    document_id: number;
    chunk_index: number;
    text: string;
    title: string;
    score: number;
    source_url: string | null;
    tier: string | null;
    captured_at: number | null;
    consolidated_into: number | null;
  };
  const hits: WebBrainHit[] = (raw as RawHit[]).map((r) => {
    const tierMul = TIER_BOOST[r.tier ?? "realtime"] ?? 1.0;
    const recency = clamp(((r.captured_at ?? 0) - (now - 30 * DAY)) / (30 * DAY), 0, 1);
    const consolidatedMul = r.consolidated_into != null ? 0.85 : 1.0;
    const score = r.score * tierMul * consolidatedMul * (1 + 0.08 * recency);
    return {
      chunkId: r.numericId,
      documentId: r.document_id,
      chunkIndex: r.chunk_index,
      text: r.text,
      title: r.title,
      score,
      url: r.source_url,
      tier: r.tier,
      capturedAt: r.captured_at,
      excerpt: r.text.slice(0, 240),
    };
  });

  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
