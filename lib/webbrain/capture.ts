import { db } from "../db";
import { embedBatch } from "../embeddings";
import { insertChunk } from "../vector";
import { markdownChunker } from "../chunker";
import { sha256OfString } from "../hash";
import { audit } from "../audit";
import { scrubCapture } from "./scrubber";
import { compressCapture } from "./compress";
import { WEBBRAIN_PROMPT_VERSION } from "./prompts";

export type CaptureInput = {
  url: string;
  title: string;
  /** Raw readable text. In local mode this is ignored if `compressed` is set. */
  text: string;
  highlights?: string[];
  note?: string;
  capturedAt: number;
  mode: "cloud" | "local";
  /** Local mode: the extension's in-browser WebLLM compression. */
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

/**
 * Turn one browser capture into a `documents` row tagged source='web_brain',
 * tier='realtime', with its summary chunked + embedded into `chunks`. Mirrors
 * lib/ingest.ts (the file pipeline) but for already-text web content.
 *
 * Pipeline: scrub → drop-check → dedup → compress (cloud only) → chunk → embed.
 * Dedup runs BEFORE compression so a re-read of the same page never pays for a
 * second LLM call.
 */
export async function ingestCapture(input: CaptureInput): Promise<CaptureResult> {
  const rawContent =
    input.mode === "local" && input.compressed ? input.compressed : input.text;
  if (!rawContent || !rawContent.trim()) {
    return { ok: false, error: "empty capture" };
  }

  // 1. Sensitive-info pre-scan. Over-threshold → drop the whole capture.
  const scrub = scrubCapture(rawContent);
  if (scrub.drop) {
    audit("webbrain_capture_dropped", "url", input.url, {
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

  // 2. Dedup by hash of (url + scrubbed content) — before the compress call.
  const hash = sha256OfString(`${input.url}\n${scrub.scrubbed}`);
  const existing = db
    .prepare(`SELECT id, status FROM documents WHERE content_hash = ?`)
    .get(hash) as { id: number; status: string } | undefined;
  if (existing && existing.status === "ready") {
    return {
      ok: true,
      documentId: existing.id,
      deduped: true,
      dropped: false,
      redactionCount: scrub.redactionCount,
    };
  }

  // 3. Compress (cloud) or use the already-compressed scrubbed text (local).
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

  // 4. The capture IS a document. Create the row with web_brain metadata.
  const now = Date.now();
  let docId: number;
  if (existing) {
    db.prepare(
      `UPDATE documents SET status='embedding', updated_at=? WHERE id=?`,
    ).run(now, existing.id);
    db.prepare(`DELETE FROM chunks WHERE document_id=?`).run(existing.id);
    docId = existing.id;
  } else {
    const info = db
      .prepare(
        `INSERT INTO documents
           (title, original_filename, mime, size_bytes, content_hash, storage_path,
            status, prompt_version, source, source_url, captured_at, tier,
            highlights_json, note, created_at, updated_at)
         VALUES (?, ?, 'text/web-capture', ?, ?, ?, 'embedding', ?,
                 'web_brain', ?, ?, 'realtime', ?, ?, ?, ?)`,
      )
      .run(
        input.title || input.url,
        input.url,
        summary.length,
        hash,
        input.url, // storage_path: captures have no file on disk; the URL is the locator
        WEBBRAIN_PROMPT_VERSION,
        input.url,
        input.capturedAt || now,
        input.highlights?.length ? JSON.stringify(input.highlights) : null,
        input.note ?? null,
        now,
        now,
      );
    docId = Number(info.lastInsertRowid);
  }

  audit("webbrain_capture", "document", docId, {
    url: input.url,
    mode: input.mode,
    topics,
    redactionCount: scrub.redactionCount,
  });

  // 5. Chunk + embed the summary (what we index and cite).
  try {
    const indexText = topics.length
      ? `${summary}\n\nTopics: ${topics.join(", ")}`
      : summary;
    const chunks = markdownChunker(indexText);
    if (!chunks.length) throw new Error("chunker produced no chunks");

    let cIdx = 0;
    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      const batch = chunks.slice(i, i + EMBED_BATCH);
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
      `UPDATE documents
       SET status='ready', chunk_count=?, parsed_markdown_preview=?, updated_at=?
       WHERE id=?`,
    ).run(chunks.length, summary.slice(0, 1000), Date.now(), docId);

    return {
      ok: true,
      documentId: docId,
      deduped: false,
      dropped: false,
      redactionCount: scrub.redactionCount,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db.prepare(
      `UPDATE documents SET status='error', error_message=?, updated_at=? WHERE id=?`,
    ).run(message, Date.now(), docId);
    return { ok: false, error: message };
  }
}
