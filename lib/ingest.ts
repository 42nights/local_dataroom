import { convex } from "./db";
import { embedBatch } from "./embeddings";
import { insertChunkBatch, deleteChunksForDocument } from "./vector";
import { parseToMarkdown } from "./parsers";
import { scrubSecrets } from "./scrubber";
import { markdownChunker } from "./chunker";
import { sha256OfBuffer } from "./hash";
import { PROMPT_VERSION } from "./prompts";
import { audit } from "./audit";
import { runCompliancePass } from "./compliance";
import { emitDeploymentEvent } from "./castle/events";
import { api } from "../convex/_generated/api";

export type IngestResult =
  | { ok: true; documentId: number; deduped: boolean }
  | { ok: false; error: string; documentId?: number };

const EMBED_BATCH = 96;

export type DocumentRow = {
  id: number;
  title: string;
  original_filename: string;
  mime: string;
  size_bytes: number;
  content_hash: string;
  storage_path: string;
  status: string;
  parser_used: string | null;
  prompt_version: string | null;
  parsed_markdown_preview: string | null;
  chunk_count: number | null;
  error_message: string | null;
  created_at: number;
  updated_at: number;
};

export async function ingestFile(args: {
  bytes: Buffer;
  originalFilename: string;
  mime: string;
  title?: string;
}): Promise<IngestResult> {
  const hash = sha256OfBuffer(args.bytes);

  const existing = await convex.query(api.documents.getDocumentByHash, {
    content_hash: hash,
  });

  if (existing && existing.status === "ready") {
    return { ok: true, documentId: existing.numericId, deduped: true };
  }

  // In Convex we store the hash as the storage path (no disk; the file bytes
  // are in-memory in the request handler and don't need to be persisted for
  // the RAG pipeline — only the parsed markdown matters). For uploads we store
  // a placeholder path; web brain captures store the URL.
  const storagePath = hash;

  const now = Date.now();
  let docId: number;
  if (existing) {
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: existing.numericId,
      status: "parsing",
      prompt_version: PROMPT_VERSION,
      updated_at: now,
    });
    await deleteChunksForDocument(existing.numericId);
    docId = existing.numericId;
  } else {
    docId = await convex.mutation(api.documents.insertDocument, {
      title: args.title ?? args.originalFilename,
      original_filename: args.originalFilename,
      mime: args.mime,
      size_bytes: args.bytes.length,
      content_hash: hash,
      storage_path: storagePath,
      status: "parsing",
      prompt_version: PROMPT_VERSION,
      created_at: now,
      updated_at: now,
    });
  }

  await audit("upload", "document", docId, {
    filename: args.originalFilename,
    sizeBytes: args.bytes.length,
    mime: args.mime,
  });

  try {
    const { markdown, parserUsed } = await parseToMarkdown(
      args.bytes,
      args.mime,
      args.originalFilename,
    );
    const { text: scrubbed, matches } = scrubSecrets(markdown);
    if (matches.length) {
      console.warn(
        `[ingest] redacted ${matches.length} secrets from ${args.originalFilename} (${matches.map((m) => m.kind).join(",")})`,
      );
    }
    const chunks = markdownChunker(scrubbed);
    if (!chunks.length) throw new Error("Chunker produced no chunks");

    const compliance = await runCompliancePass({
      documentId: docId,
      contentHash: hash,
      scrubbed,
      chunkTexts: chunks.map((c) => c.text),
    });
    if (compliance.severity !== "clean") {
      console.warn(
        `[ingest] ${args.originalFilename}: compliance ${compliance.severity} (${compliance.labels.join(",")})`,
      );
    }

    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "embedding",
      parser_used: parserUsed,
      parsed_markdown_preview: scrubbed.slice(0, 1000),
      updated_at: Date.now(),
    });

    // Embed + store chunks in batches
    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      const batch = chunks.slice(i, i + EMBED_BATCH);
      const vectors = await embedBatch(batch.map((c) => c.text));
      const chunkArgs = batch.map((chunk, j) => {
        const cIdx = i + j;
        const cc = compliance.chunkCompliance[cIdx];
        return {
          documentId: docId,
          chunkIndex: cIdx,
          text: chunk.text,
          embedding: vectors[j],
          complianceLabels: cc?.labels,
          complianceSeverity: cc?.severity,
        };
      });
      await insertChunkBatch(chunkArgs);
    }

    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "ready",
      chunk_count: chunks.length,
      updated_at: Date.now(),
    });

    void emitDeploymentEvent({
      kind: "document_ingested",
      document_id: String(docId),
      chunk_count: chunks.length,
      labels: compliance.labels,
    });

    return { ok: true, documentId: docId, deduped: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await convex.mutation(api.documents.updateDocumentStatus, {
      numericId: docId,
      status: "error",
      error_message: message,
      updated_at: Date.now(),
    });
    return { ok: false, error: message, documentId: docId };
  }
}

export async function deleteDocument(documentId: number): Promise<void> {
  await convex.mutation(api.documents.deleteDocument, { numericId: documentId });
  await deleteChunksForDocument(documentId);
  await audit("delete", "document", documentId);
}

export async function renameDocument(documentId: number, title: string): Promise<void> {
  await convex.mutation(api.documents.updateDocumentField, {
    numericId: documentId,
    field: "title",
    value: title.trim(),
    updated_at: Date.now(),
  });
  await audit("rename", "document", documentId, { title });
}

export async function listDocuments(): Promise<DocumentRow[]> {
  const rows = await convex.query(api.documents.listDocuments, {});
  return rows.map(toDocumentRow);
}

export async function getDocument(id: number): Promise<DocumentRow | null> {
  const row = await convex.query(api.documents.getDocumentByNumericId, {
    numericId: id,
  });
  return row ? toDocumentRow(row) : null;
}

function toDocumentRow(r: {
  numericId: number;
  title: string;
  original_filename: string;
  mime: string;
  size_bytes: number;
  content_hash: string;
  storage_path: string;
  status: string;
  parser_used?: string;
  prompt_version?: string;
  parsed_markdown_preview?: string;
  chunk_count?: number;
  error_message?: string;
  created_at: number;
  updated_at: number;
}): DocumentRow {
  return {
    id: r.numericId,
    title: r.title,
    original_filename: r.original_filename,
    mime: r.mime,
    size_bytes: r.size_bytes,
    content_hash: r.content_hash,
    storage_path: r.storage_path,
    status: r.status,
    parser_used: r.parser_used ?? null,
    prompt_version: r.prompt_version ?? null,
    parsed_markdown_preview: r.parsed_markdown_preview ?? null,
    chunk_count: r.chunk_count ?? null,
    error_message: r.error_message ?? null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}
