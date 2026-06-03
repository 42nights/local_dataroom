import { convex } from "../db";
import { embedBatch } from "../embeddings";
import { insertChunkBatch } from "../vector";
import { markdownChunker } from "../chunker";
import { sha256OfString } from "../hash";
import { audit } from "../audit";
import { scrubCapture } from "./scrubber";
import { compressCapture } from "./compress";
import { WEBBRAIN_PROMPT_VERSION } from "./prompts";
import { api } from "../../convex/_generated/api";

export type CaptureInput = {
  url: string;
  title: string;
  text: string;
  highlights?: string[];
  note?: string;
  capturedAt: number;
  mode: "cloud" | "local";
  compressed?: string;
};

export type CaptureResult =
  | {
      ok: true;
      documentId: number;
      deduped: boolean;
      dropped: boolean;
      redactionCount: number;
    }
  | { ok: false; error: string };

const EMBED_BATCH = 96;

export async function ingestCapture(input: CaptureInput): Promise<CaptureResult> {
  const rawContent =
    input.mode === "local" && input.compressed ? input.compressed : input.text;
  if (!rawContent || !rawContent.trim()) {
    return { ok: false, error: "empty capture" };
  }

  const scrub = scrubCapture(rawContent);
  if (scrub.drop) {
    await audit("webbrain_capture_dropped", "url", input.url, {
      redactionCount: scrub.redactionCount,
      kinds: scrub.kinds,
    });
    return {
      ok: true,
      documentId: -1,
      deduped: false,
      dropped: true,
      redactionCount: scrub.redactionCount,
    };
  }

  const hash = sha256OfString(`${input.url}\n${scrub.scrubbed}`);
  const existing = await convex.query(api.documents.getDocumentByHash, {
    content_hash: hash,
  });
  if (existing && existing.status === "ready") {
    return {
      ok: true,
      documentId: existing.numericId,
      deduped: true,
      dropped: false,
      redactionCount: scrub.redactionCount,
    };
  }

  let summary: string;
  let topics: string[] = [];
  if (input.mode === "cloud") {
    const c = await compressCapture({
      url: input.url,
      title: input.title,
      text: scrub.scrubbed,
      highlights: input.highlights,
      note: input.note,
    });
    summary = c.dense_summary;
    topics = c.topics;
  } else {
    summary = scrub.scrubbed;
  }
  if (!summary.trim()) return { ok: false, error: "compression produced empty summary" };

  const now = Date.now();
  let docId: number;
  if (existing) {
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: existing.numericId,
      status: "embedding",
      updated_at: now,
    });
    // Delete existing chunks
    const { deleteChunksForDocument } = await import("../vector");
    await deleteChunksForDocument(existing.numericId);
    docId = existing.numericId;
  } else {
    docId = await convex.mutation(api.documents.insertDocument, {
      title: input.title || input.url,
      original_filename: input.url,
      mime: "text/web-capture",
      size_bytes: summary.length,
      content_hash: hash,
      storage_path: input.url,
      status: "embedding",
      prompt_version: WEBBRAIN_PROMPT_VERSION,
      source: "web_brain",
      source_url: input.url,
      captured_at: input.capturedAt || now,
      tier: "realtime",
      highlights_json: input.highlights?.length
        ? JSON.stringify(input.highlights)
        : undefined,
      note: input.note,
      created_at: now,
      updated_at: now,
    });
  }

  await audit("webbrain_capture", "document", docId, {
    url: input.url,
    mode: input.mode,
    topics,
    redactionCount: scrub.redactionCount,
  });

  try {
    const indexText = topics.length
      ? `${summary}\n\nTopics: ${topics.join(", ")}`
      : summary;
    const chunks = markdownChunker(indexText);
    if (!chunks.length) throw new Error("chunker produced no chunks");

    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      const batch = chunks.slice(i, i + EMBED_BATCH);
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
      parsed_markdown_preview: summary.slice(0, 1000),
      updated_at: Date.now(),
    });

    return {
      ok: true,
      documentId: docId,
      deduped: false,
      dropped: false,
      redactionCount: scrub.redactionCount,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "error",
      error_message: message,
      updated_at: Date.now(),
    });
    return { ok: false, error: message };
  }
}
