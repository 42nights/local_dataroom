import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// ---------------------------------------------------------------------------
// document_compliance
// ---------------------------------------------------------------------------

export const upsertDocumentCompliance = mutation({
  args: {
    document_id: v.number(),
    labels_json: v.string(),
    highest_severity: v.string(),
    findings_json: v.string(),
    regex_pass_version: v.string(),
    llm_pass_version: v.optional(v.string()),
    llm_pass_model: v.optional(v.string()),
    scanned_at: v.number(),
  },
  handler: async (ctx, args) => {
    // Delete existing rows for this document then insert fresh (mirrors SQLite DELETE + INSERT)
    const existing = await ctx.db
      .query("document_compliance")
      .withIndex("by_document", (q) => q.eq("document_id", args.document_id))
      .collect();
    for (const row of existing) {
      await ctx.db.delete(row._id);
    }
    await ctx.db.insert("document_compliance", args);
  },
});

// Remove compliance rows whose document no longer exists. Defensive cleanup for
// rows orphaned before deleteDocument cascaded; safe to run any time.
export const deleteOrphanedCompliance = mutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const docs = await ctx.db.query("documents").collect();
    const liveIds = new Set(docs.map((d) => d.numericId));
    const rows = await ctx.db.query("document_compliance").collect();
    let deleted = 0;
    for (const row of rows) {
      if (!liveIds.has(row.document_id)) {
        await ctx.db.delete(row._id);
        deleted++;
      }
    }
    return deleted;
  },
});

export const getDocumentCompliance = query({
  args: { document_id: v.number() },
  handler: async (ctx, { document_id }) => {
    const rows = await ctx.db
      .query("document_compliance")
      .withIndex("by_document", (q) => q.eq("document_id", document_id))
      .order("desc")
      .take(1);
    return rows[0] ?? null;
  },
});

export const complianceSummaryData = query({
  args: {},
  handler: async (ctx) => {
    const totalDocs = await ctx.db.query("documents").collect();
    const rows = await ctx.db.query("document_compliance").collect();
    // Join with documents to get titles, dropping rows that point at a doc that
    // no longer exists (a delete that didn't cascade) so counts and offenders
    // never include a dangling "Unknown" row.
    const docMap = new Map(totalDocs.map((d) => [d.numericId, d.title]));
    return {
      total_documents: totalDocs.length,
      rows: rows
        .filter((r) => docMap.has(r.document_id))
        .map((r) => ({
          document_id: r.document_id,
          labels_json: r.labels_json,
          highest_severity: r.highest_severity,
          scanned_at: r.scanned_at,
          title: docMap.get(r.document_id) as string,
        })),
    };
  },
});

// ---------------------------------------------------------------------------
// compliance_llm_cache
// ---------------------------------------------------------------------------

export const getComplianceCache = query({
  args: {
    content_hash: v.string(),
    prompt_version: v.string(),
    model: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("compliance_llm_cache")
      .withIndex("by_key", (q) =>
        q
          .eq("content_hash", args.content_hash)
          .eq("prompt_version", args.prompt_version)
          .eq("model", args.model),
      )
      .unique();
  },
});

export const setComplianceCache = mutation({
  args: {
    content_hash: v.string(),
    prompt_version: v.string(),
    model: v.string(),
    findings_json: v.string(),
    created_at: v.number(),
  },
  handler: async (ctx, args) => {
    // Upsert: delete existing then insert
    const existing = await ctx.db
      .query("compliance_llm_cache")
      .withIndex("by_key", (q) =>
        q
          .eq("content_hash", args.content_hash)
          .eq("prompt_version", args.prompt_version)
          .eq("model", args.model),
      )
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        findings_json: args.findings_json,
        created_at: args.created_at,
      });
    } else {
      await ctx.db.insert("compliance_llm_cache", args);
    }
  },
});
