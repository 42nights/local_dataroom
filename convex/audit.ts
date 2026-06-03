import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

export const insertAudit = mutation({
  args: {
    action: v.string(),
    target_type: v.string(),
    target_id: v.string(),
    metadata_json: v.optional(v.string()),
    ts: v.number(),
  },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "audit_log",
    });
    await ctx.db.insert("audit_log", { ...args, numericId });
    return numericId;
  },
});

export const recentAudit = query({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    return await ctx.db
      .query("audit_log")
      .withIndex("by_ts")
      .order("desc")
      .take(limit);
  },
});
