import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

// ---------------------------------------------------------------------------
// web_brain_tokens
// ---------------------------------------------------------------------------

export const insertToken = mutation({
  args: {
    token_hash: v.string(),
    device_label: v.optional(v.string()),
    created_at: v.number(),
  },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "web_brain_tokens",
    });
    await ctx.db.insert("web_brain_tokens", { ...args, numericId });
    return numericId;
  },
});

export const getTokenByHash = query({
  args: { token_hash: v.string() },
  handler: async (ctx, { token_hash }) => {
    return await ctx.db
      .query("web_brain_tokens")
      .withIndex("by_token_hash", (q) => q.eq("token_hash", token_hash))
      .unique();
  },
});

export const touchToken = mutation({
  args: { numericId: v.number(), last_used_at: v.number() },
  handler: async (ctx, { numericId, last_used_at }) => {
    const row = await ctx.db
      .query("web_brain_tokens")
      .withIndex("by_token_hash") // we'll search by numericId via collect
      .collect()
      .then((rows) => rows.find((r) => r.numericId === numericId));
    if (row) await ctx.db.patch(row._id, { last_used_at });
  },
});

export const revokeToken = mutation({
  args: { numericId: v.number(), revoked_at: v.number() },
  handler: async (ctx, { numericId, revoked_at }) => {
    const rows = await ctx.db.query("web_brain_tokens").collect();
    const row = rows.find((r) => r.numericId === numericId);
    if (row) await ctx.db.patch(row._id, { revoked_at });
  },
});

// ---------------------------------------------------------------------------
// web_brain_consolidations
// ---------------------------------------------------------------------------

export const getConsolidation = query({
  args: { tier: v.string(), window_start: v.number(), window_end: v.number() },
  handler: async (ctx, { tier, window_start, window_end }) => {
    const rows = await ctx.db
      .query("web_brain_consolidations")
      .withIndex("by_window_key", (q) =>
        q.eq("tier", tier).eq("window_start", window_start),
      )
      .collect();
    return rows.find((r) => r.window_end === window_end) ?? null;
  },
});

export const insertConsolidation = mutation({
  args: {
    tier: v.string(),
    window_start: v.number(),
    window_end: v.number(),
    source_count: v.number(),
    topics_json: v.string(),
    parent_document_id: v.optional(v.number()),
    created_at: v.number(),
  },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "web_brain_consolidations",
    });
    await ctx.db.insert("web_brain_consolidations", { ...args, numericId });
    return numericId;
  },
});
