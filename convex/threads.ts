import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

export const createThread = mutation({
  args: { title: v.string(), created_at: v.number(), updated_at: v.number() },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "threads",
    });
    await ctx.db.insert("threads", { ...args, numericId });
    return numericId;
  },
});

export const listThreads = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("threads")
      .withIndex("by_updated_at")
      .order("desc")
      .take(100);
  },
});

export const getThread = query({
  args: { numericId: v.number() },
  handler: async (ctx, { numericId }) => {
    return await ctx.db
      .query("threads")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
  },
});

export const touchThread = mutation({
  args: {
    numericId: v.number(),
    title: v.optional(v.string()),
    updated_at: v.number(),
  },
  handler: async (ctx, { numericId, title, updated_at }) => {
    const thread = await ctx.db
      .query("threads")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!thread) return;
    const patch: Record<string, unknown> = { updated_at };
    if (title !== undefined) patch["title"] = title;
    await ctx.db.patch(thread._id, patch);
  },
});

export const deleteThread = mutation({
  args: { numericId: v.number() },
  handler: async (ctx, { numericId }) => {
    const thread = await ctx.db
      .query("threads")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!thread) return;
    await ctx.db.delete(thread._id);
    // Cascade: delete messages
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread_id", numericId))
      .collect();
    for (const m of messages) {
      await ctx.db.delete(m._id);
    }
  },
});
