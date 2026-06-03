import { mutation, query, action } from "./_generated/server";
import { v } from "convex/values";
import { internal, api } from "./_generated/api";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const getChunksByDocument = query({
  args: { document_id: v.number() },
  handler: async (ctx, { document_id }) => {
    return await ctx.db
      .query("chunks")
      .withIndex("by_document", (q) => q.eq("document_id", document_id))
      .order("asc")
      .collect();
  },
});

export const getChunksByDocumentRange = query({
  args: {
    document_id: v.number(),
    min_chunk_index: v.number(),
    max_chunk_index: v.number(),
  },
  handler: async (ctx, { document_id, min_chunk_index, max_chunk_index }) => {
    const chunks = await ctx.db
      .query("chunks")
      .withIndex("by_document", (q) => q.eq("document_id", document_id))
      .collect();
    return chunks.filter(
      (c) => c.chunk_index >= min_chunk_index && c.chunk_index <= max_chunk_index,
    );
  },
});

// Load chunk rows by their Convex _ids (used after vector search)
export const getChunksByIds = query({
  args: { ids: v.array(v.id("chunks")) },
  handler: async (ctx, { ids }) => {
    const results = await Promise.all(ids.map((id) => ctx.db.get(id)));
    return results.filter((r): r is NonNullable<typeof r> => r !== null);
  },
});

// Load chunk + parent document title for a list of Convex chunk ids.
export const getChunksWithDocTitle = query({
  args: { ids: v.array(v.id("chunks")) },
  handler: async (ctx, { ids }) => {
    const chunks = await Promise.all(ids.map((id) => ctx.db.get(id)));
    const validChunks = chunks.filter((c): c is NonNullable<typeof c> => c !== null);

    // Unique document_ids
    const docIds = [...new Set(validChunks.map((c) => c.document_id))];
    const docs = await Promise.all(
      docIds.map((nid) =>
        ctx.db
          .query("documents")
          .withIndex("by_numeric_id", (q) => q.eq("numericId", nid))
          .unique(),
      ),
    );
    const docMap = new Map(
      docs
        .filter((d): d is NonNullable<typeof d> => d !== null)
        .map((d) => [d.numericId, d.title]),
    );

    return validChunks.map((c) => ({
      _id: c._id,
      numericId: c.numericId,
      document_id: c.document_id,
      chunk_index: c.chunk_index,
      text: c.text,
      title: docMap.get(c.document_id) ?? "Unknown",
    }));
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

// Insert a batch of chunks (call in batches of ~50 from the app layer)
export const insertChunkBatch = mutation({
  args: {
    chunks: v.array(
      v.object({
        document_id: v.number(),
        chunk_index: v.number(),
        text: v.string(),
        token_count: v.optional(v.number()),
        embedding: v.array(v.float64()),
        compliance_labels_json: v.optional(v.string()),
        compliance_severity: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { chunks }): Promise<number[]> => {
    const ids: number[] = [];
    for (const chunk of chunks) {
      const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
        name: "chunks",
      });
      await ctx.db.insert("chunks", { ...chunk, numericId });
      ids.push(numericId);
    }
    return ids;
  },
});

export const deleteChunksByDocument = mutation({
  args: { document_id: v.number() },
  handler: async (ctx, { document_id }) => {
    const chunks = await ctx.db
      .query("chunks")
      .withIndex("by_document", (q) => q.eq("document_id", document_id))
      .collect();
    for (const c of chunks) {
      await ctx.db.delete(c._id);
    }
  },
});

export const updateChunkCompliance = mutation({
  args: {
    document_id: v.number(),
    chunk_index: v.number(),
    compliance_labels_json: v.string(),
    compliance_severity: v.string(),
  },
  handler: async (ctx, { document_id, chunk_index, compliance_labels_json, compliance_severity }) => {
    const chunk = await ctx.db
      .query("chunks")
      .withIndex("by_document_chunk", (q) =>
        q.eq("document_id", document_id).eq("chunk_index", chunk_index),
      )
      .unique();
    if (chunk) {
      await ctx.db.patch(chunk._id, { compliance_labels_json, compliance_severity });
    }
  },
});

// ---------------------------------------------------------------------------
// Vector search action (only available in actions, not queries/mutations)
// ---------------------------------------------------------------------------

export type SearchChunkHit = {
  numericId: number;
  document_id: number;
  chunk_index: number;
  text: string;
  score: number;
  title: string;
};

export const searchChunks = action({
  args: {
    embedding: v.array(v.float64()),
    k: v.number(),
  },
  handler: async (ctx, { embedding, k }): Promise<SearchChunkHit[]> => {
    const results = await ctx.vectorSearch("chunks", "by_embedding", {
      vector: embedding,
      limit: k,
    });
    if (results.length === 0) return [];

    const rows: Array<{
      _id: string;
      numericId: number;
      document_id: number;
      chunk_index: number;
      text: string;
      title: string;
    }> = await ctx.runQuery(api.chunks.getChunksWithDocTitle, {
      ids: results.map((r) => r._id),
    });

    // Map scores back by string ID
    const scoreMap = new Map(results.map((r) => [r._id as string, r._score]));
    return rows.map((h) => ({
      numericId: h.numericId,
      document_id: h.document_id,
      chunk_index: h.chunk_index,
      text: h.text,
      title: h.title,
      score: scoreMap.get(h._id) ?? 0,
    }));
  },
});

// Web-brain scoped vector search (only source='web_brain' + status='ready' docs)
export type WebBrainSearchHit = SearchChunkHit & {
  source_url: string | null;
  tier: string | null;
  captured_at: number | null;
  consolidated_into: number | null;
};

export const searchWebBrainChunks = action({
  args: { embedding: v.array(v.float64()), k: v.number() },
  handler: async (ctx, { embedding, k }): Promise<WebBrainSearchHit[]> => {
    // Retrieve top k*3 to allow post-filter down to k
    const raw = await ctx.vectorSearch("chunks", "by_embedding", {
      vector: embedding,
      limit: Math.min(k * 3, 256),
    });
    if (raw.length === 0) return [];

    const rows: Array<{
      _id: string;
      numericId: number;
      document_id: number;
      chunk_index: number;
      text: string;
      title: string;
    }> = await ctx.runQuery(api.chunks.getChunksWithDocTitle, {
      ids: raw.map((r) => r._id),
    });

    const scoreMap = new Map(raw.map((r) => [r._id as string, r._score]));

    // Load web-brain metadata for each document
    const docIds = [...new Set(rows.map((r) => r.document_id))];
    const docMetas: Array<{
      numericId: number;
      source: string | null;
      source_url: string | null;
      tier: string | null;
      captured_at: number | null;
      consolidated_into: number | null;
      status: string;
    }> = await ctx.runQuery(api.chunks.getDocMetaForSearch, { numericIds: docIds });

    const docMetaMap = new Map(docMetas.map((d) => [d.numericId, d]));

    const hits: WebBrainSearchHit[] = [];
    for (const row of rows) {
      const meta = docMetaMap.get(row.document_id);
      if (!meta || meta.source !== "web_brain" || meta.status !== "ready") continue;
      hits.push({
        numericId: row.numericId,
        document_id: row.document_id,
        chunk_index: row.chunk_index,
        text: row.text,
        score: scoreMap.get(row._id) ?? 0,
        title: row.title,
        source_url: meta.source_url,
        tier: meta.tier,
        captured_at: meta.captured_at,
        consolidated_into: meta.consolidated_into,
      });
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, k);
  },
});

export const getDocMetaForSearch = query({
  args: { numericIds: v.array(v.number()) },
  handler: async (ctx, { numericIds }) => {
    const results = await Promise.all(
      numericIds.map((nid) =>
        ctx.db
          .query("documents")
          .withIndex("by_numeric_id", (q) => q.eq("numericId", nid))
          .unique(),
      ),
    );
    return results
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .map((d) => ({
        numericId: d.numericId,
        source: d.source ?? null,
        source_url: d.source_url ?? null,
        tier: d.tier ?? null,
        captured_at: d.captured_at ?? null,
        consolidated_into: d.consolidated_into ?? null,
        status: d.status,
      }));
  },
});
