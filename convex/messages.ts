import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

export const addMessage = mutation({
  args: {
    thread_id: v.number(),
    role: v.string(),
    content: v.string(),
    status: v.string(),
    answerable: v.optional(v.number()),
    confidence: v.optional(v.string()),
    citations_json: v.optional(v.string()),
    followups_json: v.optional(v.string()),
    prompt_version: v.optional(v.string()),
    error_message: v.optional(v.string()),
    created_at: v.number(),
  },
  handler: async (ctx, args): Promise<number> => {
    const numericId: number = await ctx.runMutation(internal.sequences.nextSeq, {
      name: "messages",
    });
    await ctx.db.insert("messages", { ...args, numericId });
    return numericId;
  },
});

export const updateAssistantMessage = mutation({
  args: {
    numericId: v.number(),
    content: v.string(),
    answerable: v.optional(v.number()),
    confidence: v.optional(v.string()),
    citations_json: v.optional(v.string()),
    followups_json: v.optional(v.string()),
    prompt_version: v.optional(v.string()),
  },
  handler: async (ctx, { numericId, ...fields }) => {
    const msg = await ctx.db
      .query("messages")
      .withIndex("by_numeric_id", (q) => q.eq("numericId", numericId))
      .unique();
    if (!msg) throw new Error(`message ${numericId} not found`);
    await ctx.db.patch(msg._id, fields);
  },
});

export const getMessages = query({
  args: { thread_id: v.number() },
  handler: async (ctx, { thread_id }) => {
    return await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread_id", thread_id))
      .order("asc")
      .collect();
  },
});

export const getRecentHistory = query({
  args: { thread_id: v.number(), limit: v.number() },
  handler: async (ctx, { thread_id, limit }) => {
    const all = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread_id", thread_id))
      .order("desc")
      .collect();
    // Filter to complete user/assistant messages then reverse for chronological order
    const filtered = all
      .filter(
        (m) =>
          m.status === "complete" && (m.role === "user" || m.role === "assistant"),
      )
      .slice(0, limit)
      .reverse();
    return filtered;
  },
});
