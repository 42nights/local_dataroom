import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

/**
 * Atomically increment and return the next integer sequence value for the
 * given name. Convex mutations are serializable, so this is safe against
 * concurrent calls. Internal so only other Convex functions can call it.
 */
export const nextSeq = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, { name }): Promise<number> => {
    const existing = await ctx.db
      .query("sequences")
      .withIndex("by_name", (q) => q.eq("name", name))
      .unique();
    if (existing) {
      const next = existing.next + 1;
      await ctx.db.patch(existing._id, { next });
      return next;
    }
    // First time: seed at 1
    await ctx.db.insert("sequences", { name, next: 1 });
    return 1;
  },
});
