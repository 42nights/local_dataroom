import { db } from "../db";
import { embedBatch } from "../embeddings";
import { insertChunk } from "../vector";
import { markdownChunker } from "../chunker";
import { sha256OfString } from "../hash";
import { audit } from "../audit";
import { callStructured } from "./structured";
import {
  CONSOLIDATION_TOOL,
  ConsolidationSchema,
  consolidationPrompt,
  sanitizeField,
  WEBBRAIN_PROMPT_VERSION,
} from "./prompts";

export type Tier = "daily" | "weekly" | "monthly";

// Each tier consolidates the one below it.
const SOURCE_TIER: Record<Tier, string> = {
  daily: "realtime",
  weekly: "daily",
  monthly: "weekly",
};

const DAY = 24 * 60 * 60 * 1000;

type SourceDoc = {
  id: number;
  source_url: string | null;
  title: string;
  captured_at: number | null;
  preview: string | null;
};

export type ConsolidateResult =
  | {
      ok: true;
      tier: Tier;
      consolidatedDocumentId: number | null;
      sourceCount: number;
      topics: number;
      skippedReason?: "already-consolidated" | "no-sources";
    }
  | { ok: false; error: string };

/**
 * Default time window for a tier, ending at `now`:
 *   daily   → the trailing 1 day
 *   weekly  → the trailing 7 days
 *   monthly → the trailing 30 days
 * Crons pass these; callers can override with an explicit window for backfill.
 */
export function defaultWindow(tier: Tier, now: number): { start: number; end: number } {
  const span = tier === "daily" ? DAY : tier === "weekly" ? 7 * DAY : 30 * DAY;
  return { start: now - span, end: now };
}

export async function consolidateTier(args: {
  tier: Tier;
  windowStart: number;
  windowEnd: number;
}): Promise<ConsolidateResult> {
  const sourceTier = SOURCE_TIER[args.tier];

  // Idempotent: a consolidation for this exact window is done once.
  const already = db
    .prepare(
      `SELECT id FROM web_brain_consolidations
       WHERE tier=? AND window_start=? AND window_end=?`,
    )
    .get(args.tier, args.windowStart, args.windowEnd) as { id: number } | undefined;
  if (already) {
    return {
      ok: true,
      tier: args.tier,
      consolidatedDocumentId: null,
      sourceCount: 0,
      topics: 0,
      skippedReason: "already-consolidated",
    };
  }

  const sources = db
    .prepare(
      `SELECT id, source_url, title, captured_at,
              parsed_markdown_preview AS preview
       FROM documents
       WHERE source='web_brain' AND tier=? AND consolidated_into IS NULL
         AND captured_at >= ? AND captured_at < ? AND status='ready'
       ORDER BY captured_at ASC`,
    )
    .all(sourceTier, args.windowStart, args.windowEnd) as SourceDoc[];

  if (sources.length === 0) {
    return {
      ok: true,
      tier: args.tier,
      consolidatedDocumentId: null,
      sourceCount: 0,
      topics: 0,
      skippedReason: "no-sources",
    };
  }

  const serialized = sources
    .map(
      (s) =>
        `[capture ${s.id}] ${new Date(s.captured_at ?? 0).toISOString()} ${sanitizeField(s.source_url ?? "", 300)}\n` +
        `Title: ${sanitizeField(s.title, 200)}\n${sanitizeField(s.preview ?? "", 600)}`,
    )
    .join("\n\n---\n\n");

  const { system, user } = consolidationPrompt({
    tier: args.tier,
    capturesSerialized: serialized,
  });
  const { data } = await callStructured({
    system,
    user,
    tool: CONSOLIDATION_TOOL,
    schema: ConsolidationSchema,
    maxTokens: 2500,
  });
  if (!data || !data.topics.length) {
    return { ok: false, error: "consolidation produced no topics" };
  }

  // Render structured topics into readable, searchable text.
  const readable = data.topics
    .map((t, i) => {
      const conc = t.optional_conclusion ? `\nConclusion: ${t.optional_conclusion}` : "";
      return `## Topic ${i + 1}\n${t.summary}${conc}`;
    })
    .join("\n\n");

  const now = Date.now();
  const hash = sha256OfString(
    `webbrain:${args.tier}:${args.windowStart}:${args.windowEnd}`,
  );
  // Retry-safe: a prior attempt that failed at the embed step leaves a doc row
  // with this UNIQUE content_hash. Reuse it (re-embed) instead of colliding.
  const prior = db
    .prepare(`SELECT id FROM documents WHERE content_hash = ?`)
    .get(hash) as { id: number } | undefined;
  let docId: number;
  if (prior) {
    db.prepare(
      `UPDATE documents SET status='embedding', size_bytes=?, updated_at=? WHERE id=?`,
    ).run(readable.length, now, prior.id);
    db.prepare(`DELETE FROM chunks WHERE document_id=?`).run(prior.id);
    docId = prior.id;
  } else {
    const info = db
      .prepare(
        `INSERT INTO documents
           (title, original_filename, mime, size_bytes, content_hash, storage_path,
            status, prompt_version, source, source_url, captured_at, tier,
            created_at, updated_at)
         VALUES (?, ?, 'text/web-memory', ?, ?, ?, 'embedding', ?,
                 'web_brain', NULL, ?, ?, ?, ?)`,
      )
      .run(
        `${capitalize(args.tier)} memory · ${formatRange(args.windowStart, args.windowEnd)}`,
        `webbrain:${args.tier}:${args.windowStart}`,
        readable.length,
        hash,
        `webbrain://${args.tier}/${args.windowStart}`,
        WEBBRAIN_PROMPT_VERSION,
        args.windowStart,
        args.tier,
        now,
        now,
      );
    docId = Number(info.lastInsertRowid);
  }

  try {
    const chunks = markdownChunker(readable);
    if (!chunks.length) throw new Error("chunker produced no chunks");
    let cIdx = 0;
    for (let i = 0; i < chunks.length; i += 96) {
      const batch = chunks.slice(i, i + 96);
      const vectors = await embedBatch(batch.map((c) => c.text));
      const tx = db.transaction(() => {
        for (let j = 0; j < batch.length; j++) {
          insertChunk({
            documentId: docId,
            chunkIndex: cIdx,
            text: batch[j].text,
            embedding: vectors[j],
          });
          cIdx++;
        }
      });
      tx();
    }
    db.prepare(
      `UPDATE documents SET status='ready', chunk_count=?, parsed_markdown_preview=?, updated_at=? WHERE id=?`,
    ).run(chunks.length, readable.slice(0, 1000), Date.now(), docId);

    // Record the consolidation + fold the sources in — INSIDE the try, so an
    // embedding failure leaves the sources un-folded (consolidated_into NULL)
    // and the window retryable, never half-committed. One transaction.
    db.transaction(() => {
      db.prepare(
        `INSERT INTO web_brain_consolidations
           (tier, window_start, window_end, source_count, topics_json,
            parent_document_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        args.tier,
        args.windowStart,
        args.windowEnd,
        sources.length,
        JSON.stringify(data.topics),
        docId,
        now,
      );
      const ids = sources.map((s) => s.id);
      const ph = ids.map(() => "?").join(",");
      db.prepare(
        `UPDATE documents SET consolidated_into=? WHERE id IN (${ph})`,
      ).run(docId, ...ids);
    })();
  } catch (err) {
    db.prepare(
      `UPDATE documents SET status='error', error_message=?, updated_at=? WHERE id=?`,
    ).run(err instanceof Error ? err.message : String(err), Date.now(), docId);
    return { ok: false, error: `consolidation indexing failed: ${err}` };
  }

  audit("webbrain_consolidate", "document", docId, {
    tier: args.tier,
    sourceCount: sources.length,
    topics: data.topics.length,
  });

  return {
    ok: true,
    tier: args.tier,
    consolidatedDocumentId: docId,
    sourceCount: sources.length,
    topics: data.topics.length,
  };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatRange(start: number, end: number): string {
  const d = (t: number) => new Date(t).toISOString().slice(0, 10);
  return `${d(start)} → ${d(end)}`;
}
