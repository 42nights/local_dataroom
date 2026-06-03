import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const getDocumentByHash = query({
  args: { content_hash: v.string() },
  handler: async (ctx, { content_hash }) => {
    return await ctx.db
      .query("documents")
      .withIndex("by_content_hash", (q) => q.eq("content_hash", content_hash))
      .unique();
  },
});

export const listDocuments = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("documents")
      .withIndex("by_created_at")
      .order("desc")
      .collect();
  },
});

export const getDocumentByNumericId = query({
  args: { numericId: v.number() },
  handler: async (ctx, { numericId }) => {
    return await ctx.db
      .query("documents")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const insertDocument = mutation({
  args: {
    title: v.string(),
    original_filename: v.string(),
    mime: v.string(),
    size_bytes: v.number(),
    content_hash: v.string(),
    storage_path: v.string(),
    status: v.string(),
    prompt_version: v.optional(v.string()),
    source: v.optional(v.string()),
    source_url: v.optional(v.string()),
    captured_at: v.optional(v.number()),
    tier: v.optional(v.string()),
    highlights_json: v.optional(v.string()),
    note: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
  },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "documents",
    });
    await ctx.db.insert("documents", { ...args, numericId });
    return numericId;
  },
});

export const updateDocumentStatus = mutation({
  args: {
    numericId: v.number(),
    status: v.string(),
    parser_used: v.optional(v.string()),
    parsed_markdown_preview: v.optional(v.string()),
    chunk_count: v.optional(v.number()),
    error_message: v.optional(v.string()),
    prompt_version: v.optional(v.string()),
    size_bytes: v.optional(v.number()),
    updated_at: v.number(),
  },
  handler: async (ctx, { numericId, updated_at, ...fields }) => {
    const doc = await ctx.db
      .query("documents")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!doc) throw new Error(`document ${numericId} not found`);
    // Only patch fields that were explicitly provided (not undefined)
    const patch: Record<string, unknown> = { updated_at };
    for (const [k, v2] of Object.entries(fields)) {
      if (v2 !== undefined) patch[k] = v2;
    }
    await ctx.db.patch(doc._id, patch);
  },
});

export const updateDocumentField = mutation({
  args: {
    numericId: v.number(),
    field: v.string(),
    value: v.any(),
    updated_at: v.number(),
  },
  handler: async (ctx, { numericId, field, value, updated_at }) => {
    const doc = await ctx.db
      .query("documents")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!doc) throw new Error(`document ${numericId} not found`);
    await ctx.db.patch(doc._id, { [field]: value, updated_at });
  },
});

export const deleteDocument = mutation({
  args: { numericId: v.number() },
  handler: async (ctx, { numericId }) => {
    const doc = await ctx.db
      .query("documents")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!doc) return;
    await ctx.db.delete(doc._id);
    // Cascade: drop the compliance row so it doesn't dangle as an "Unknown"
    // offender / inflate the scanned count. (Chunks are deleted separately by
    // the ingest layer via deleteChunksForDocument.)
    const compliance = await ctx.db
      .query("document_compliance")
      .withIndex("by_document", (q) => q.eq("document_id", numericId))
      .collect();
    for (const row of compliance) {
      await ctx.db.delete(row._id);
    }
  },
});

export const listReadyDocumentIds = query({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_status", (q) => q.eq("status", "ready"))
      .collect();
    return docs.map((d) => d.numericId);
  },
});

// Mark a set of documents as consolidated_into a summary doc
export const markConsolidated = mutation({
  args: {
    sourceNumericIds: v.array(v.number()),
    summaryNumericId: v.number(),
  },
  handler: async (ctx, { sourceNumericIds, summaryNumericId }) => {
    for (const nid of sourceNumericIds) {
      const doc = await ctx.db
        .query("documents")
        .withIndex("by_numeric_id", (q) => q.eq("numericId", nid))
        .unique();
      if (doc) {
        await ctx.db.patch(doc._id, { consolidated_into: summaryNumericId });
      }
    }
  },
});

export const listWebBrainSources = query({
  args: { sourceTier: v.string(), windowStart: v.number(), windowEnd: v.number() },
  handler: async (ctx, { sourceTier, windowStart, windowEnd }) => {
    const all = await ctx.db
      .query("documents")
      .withIndex("by_source", (q) => q.eq("source", "web_brain"))
      .collect();
    return all.filter(
      (d) =>
        d.tier === sourceTier &&
        d.consolidated_into == null &&
        (d.captured_at ?? 0) >= windowStart &&
        (d.captured_at ?? 0) < windowEnd &&
        d.status === "ready",
    );
  },
});

export const getOldestWebBrainCaptureTime = query({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_source", (q) => q.eq("source", "web_brain"))
      .collect();
    const times = docs.map((d) => d.captured_at ?? 0).filter((t) => t > 0);
    return times.length ? Math.min(...times) : null;
  },
});
