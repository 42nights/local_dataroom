import { convex } from "./db";
import { embedOne } from "./embeddings";
import { api } from "../convex/_generated/api";

export type SearchHit = {
  chunkId: number;
  documentId: number;
  chunkIndex: number;
  text: string;
  score: number;
  title: string;
};

/**
 * Insert a batch of chunks into Convex in groups of ≤50 (Convex per-call
 * document-write limits). Returns the assigned numeric IDs.
 */
const INSERT_BATCH_SIZE = 50;

export async function insertChunkBatch(
  chunks: Array<{
    documentId: number;
    chunkIndex: number;
    text: string;
    embedding: Float32Array;
    tokenCount?: number;
    complianceLabels?: string[];
    complianceSeverity?: string;
  }>,
): Promise<number[]> {
  const allIds: number[] = [];
  for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
    const batch = chunks.slice(i, i + INSERT_BATCH_SIZE);
    const ids = await convex.mutation(api.chunks.insertChunkBatch, {
      chunks: batch.map((c) => ({
        document_id: c.documentId,
        chunk_index: c.chunkIndex,
        text: c.text,
        embedding: Array.from(c.embedding),
        token_count: c.tokenCount,
        compliance_labels_json: c.complianceLabels
          ? JSON.stringify(c.complianceLabels)
          : undefined,
        compliance_severity: c.complianceSeverity,
      })),
    });
    allIds.push(...ids);
  }
  return allIds;
}

export async function deleteChunksForDocument(documentId: number): Promise<void> {
  await convex.mutation(api.chunks.deleteChunksByDocument, {
    document_id: documentId,
  });
}

export async function search(
  query: string,
  opts: { limit?: number; minScore?: number } = {},
): Promise<SearchHit[]> {
  const limit = opts.limit ?? 8;
  const minScore = opts.minScore ?? 0;
  const qVec = await embedOne(query);
  return searchByVector(qVec, { limit, minScore });
}

export async function searchByVector(
  qVec: Float32Array,
  opts: { limit?: number; minScore?: number } = {},
): Promise<SearchHit[]> {
  const limit = opts.limit ?? 8;
  const minScore = opts.minScore ?? 0;
  const hits = await convex.action(api.chunks.searchChunks, {
    embedding: Array.from(qVec),
    k: limit,
  });
  return hits
    .filter((h: { score: number }) => h.score >= minScore)
    .map((h: {
      numericId: number;
      document_id: number;
      chunk_index: number;
      text: string;
      score: number;
      title: string;
    }) => ({
      chunkId: h.numericId,
      documentId: h.document_id,
      chunkIndex: h.chunk_index,
      text: h.text,
      score: h.score,
      title: h.title,
    }));
}

/**
 * Return chunks surrounding a given index (for context expansion).
 * Used by lib/search.ts to build the context block.
 */
export async function getChunkWithContext(
  documentId: number,
  chunkIndex: number,
  before = 1,
  after = 1,
): Promise<Array<{ chunk_index: number; text: string }>> {
  const chunks = await convex.query(api.chunks.getChunksByDocumentRange, {
    document_id: documentId,
    min_chunk_index: chunkIndex - before,
    max_chunk_index: chunkIndex + after,
  });
  return chunks.map((c: { chunk_index: number; text: string }) => ({
    chunk_index: c.chunk_index,
    text: c.text,
  }));
}

export async function listChunksForDocument(
  documentId: number,
): Promise<Array<{ chunk_index: number; text: string }>> {
  const chunks = await convex.query(api.chunks.getChunksByDocument, {
    document_id: documentId,
  });
  return chunks.map((c: { chunk_index: number; text: string }) => ({
    chunk_index: c.chunk_index,
    text: c.text,
  }));
}

export async function updateChunkCompliance(args: {
  documentId: number;
  chunkIndex: number;
  labelsJson: string;
  severity: string;
}): Promise<void> {
  await convex.mutation(api.chunks.updateChunkCompliance, {
    document_id: args.documentId,
    chunk_index: args.chunkIndex,
    compliance_labels_json: args.labelsJson,
    compliance_severity: args.severity,
  });
}
