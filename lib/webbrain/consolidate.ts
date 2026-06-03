import { convex } from "../db";
import { embedBatch } from "../embeddings";
import { insertChunkBatch } from "../vector";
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
import { api } from "../../convex/_generated/api";

export type Tier = "daily" | "weekly" | "monthly";

const SOURCE_TIER: Record<Tier, string> = {
  daily: "realtime",
  weekly: "daily",
  monthly: "weekly",
};

const DAY = 24 * 60 * 60 * 1000;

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

  const already = await convex.query(api.webbrain.getConsolidation, {
    tier: args.tier,
    window_start: args.windowStart,
    window_end: args.windowEnd,
  });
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

  const sources = await convex.query(api.documents.listWebBrainSources, {
    sourceTier,
    windowStart: args.windowStart,
    windowEnd: args.windowEnd,
  });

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

  type SourceDoc = {
    numericId: number;
    title: string;
    source_url?: string;
    captured_at?: number;
    parsed_markdown_preview?: string;
  };
  const serialized = (sources as SourceDoc[])
    .map(
      (s) =>
        `[capture ${s.numericId}] ${new Date(s.captured_at ?? 0).toISOString()} ${sanitizeField(s.source_url ?? "", 300)}\n` +
        `Title: ${sanitizeField(s.title, 200)}\n${sanitizeField(s.parsed_markdown_preview ?? "", 600)}`,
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

  const prior = await convex.query(api.documents.getDocumentByHash, {
    content_hash: hash,
  });
  let docId: number;
  if (prior) {
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: prior.numericId,
      status: "embedding",
      size_bytes: readable.length,
      updated_at: now,
    });
    const { deleteChunksForDocument } = await import("../vector");
    await deleteChunksForDocument(prior.numericId);
    docId = prior.numericId;
  } else {
    docId = await convex.mutation(api.documents.insertDocument, {
      title: `${capitalize(args.tier)} memory · ${formatRange(args.windowStart, args.windowEnd)}`,
      original_filename: `webbrain:${args.tier}:${args.windowStart}`,
      mime: "text/web-memory",
      size_bytes: readable.length,
      content_hash: hash,
      storage_path: `webbrain://${args.tier}/${args.windowStart}`,
      status: "embedding",
      prompt_version: WEBBRAIN_PROMPT_VERSION,
      source: "web_brain",
      captured_at: args.windowStart,
      tier: args.tier,
      created_at: now,
      updated_at: now,
    });
  }

  try {
    const chunks = markdownChunker(readable);
    if (!chunks.length) throw new Error("chunker produced no chunks");
    for (let i = 0; i < chunks.length; i += 96) {
      const batch = chunks.slice(i, i + 96);
      const vectors = await embedBatch(batch.map((c) => c.text));
      await insertChunkBatch(
        batch.map((chunk, j) => ({
          documentId: docId,
          chunkIndex: i + j,
          text: chunk.text,
          embedding: vectors[j],
        })),
      );
    }
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "ready",
      chunk_count: chunks.length,
      parsed_markdown_preview: readable.slice(0, 1000),
      updated_at: Date.now(),
    });

    await convex.mutation(api.webbrain.insertConsolidation, {
      tier: args.tier,
      window_start: args.windowStart,
      window_end: args.windowEnd,
      source_count: sources.length,
      topics_json: JSON.stringify(data.topics),
      parent_document_id: docId,
      created_at: now,
    });

    await convex.mutation(api.documents.markConsolidated, {
      sourceNumericIds: (sources as Array<{ numericId: number }>).map((s) => s.numericId),
      summaryNumericId: docId,
    });
  } catch (err) {
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "error",
      error_message: err instanceof Error ? err.message : String(err),
      updated_at: Date.now(),
    });
    return { ok: false, error: `consolidation indexing failed: ${err}` };
  }

  await audit("webbrain_consolidate", "document", docId, {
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
