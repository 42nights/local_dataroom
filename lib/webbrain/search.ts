import { db } from "../db";
import { embedOne } from "../embeddings";
import { getIndex, type SearchHit } from "../vector";

/**
 * Tier-aware retrieval over web_brain captures only. Reuses the dataroom's
 * in-memory cosine index (getIndex) but scopes to source='web_brain' and
 * applies the tiered-memory ranking from the spec:
 *   - denser tiers (the consolidated summaries) get a small boost — they're
 *     the curated "primary" search target
 *   - more-recent captures get a small recency bump
 *   - a capture that's already been folded into a summary is ranked lower
 *     (its summary is now the primary surface; it remains as a citation)
 * Boosts are small so semantic relevance still dominates.
 */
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

type Row = {
  chunk_id: number;
  document_id: number;
  chunk_index: number;
  text: string;
  title: string;
  source_url: string | null;
  tier: string | null;
  captured_at: number | null;
  consolidated_into: number | null;
};

export async function searchWebBrain(
  query: string,
  opts: { limit?: number } = {},
): Promise<WebBrainHit[]> {
  const limit = opts.limit ?? 8;
  const qVec = await embedOne(query);
  const idx = getIndex();

  const rows = db
    .prepare(
      `SELECT c.id AS chunk_id, c.document_id, c.chunk_index, c.text,
              d.title, d.source_url, d.tier, d.captured_at, d.consolidated_into
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE d.source='web_brain' AND d.status='ready'`,
    )
    .all() as Row[];

  const now = Date.now();
  const scored: WebBrainHit[] = [];
  for (const r of rows) {
    const v = idx.get(r.chunk_id);
    if (!v) continue;
    let s = 0;
    for (let i = 0; i < v.length; i++) s += qVec[i] * v[i];
    const tierMul = TIER_BOOST[r.tier ?? "realtime"] ?? 1.0;
    const recency = clamp(((r.captured_at ?? 0) - (now - 30 * DAY)) / (30 * DAY), 0, 1);
    const consolidatedMul = r.consolidated_into != null ? 0.85 : 1.0;
    const score = s * tierMul * consolidatedMul * (1 + 0.08 * recency);
    scored.push({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      chunkIndex: r.chunk_index,
      text: r.text,
      title: r.title,
      score,
      url: r.source_url,
      tier: r.tier,
      capturedAt: r.captured_at,
      excerpt: r.text.slice(0, 240),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
