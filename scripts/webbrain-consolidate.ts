import "./load-env";
import { ensureSchema } from "../lib/db/ensure";
import { db } from "../lib/db/index";
import {
  consolidateTier,
  defaultWindow,
  type Tier,
} from "../lib/webbrain/consolidate";

/**
 * Tier consolidation CLI. Runs the same logic the Vercel cron route calls.
 *
 *   npm run webbrain:consolidate                # daily+weekly+monthly, trailing windows
 *   npm run webbrain:consolidate daily          # one tier
 *   npm run webbrain:consolidate all --backfill # backfill every window over capture history
 *
 * Backfill order is daily → weekly → monthly because each tier consolidates the
 * one below it. consolidateTier is idempotent per window, so re-runs are safe.
 */

const DAY = 24 * 60 * 60 * 1000;
const SPAN: Record<Tier, number> = { daily: DAY, weekly: 7 * DAY, monthly: 30 * DAY };

function alignedWindows(tier: Tier, from: number, to: number) {
  const span = SPAN[tier];
  const out: Array<{ start: number; end: number }> = [];
  for (let start = Math.floor(from / span) * span; start < to; start += span) {
    out.push({ start, end: start + span });
  }
  return out;
}

type Result = Awaited<ReturnType<typeof consolidateTier>>;

function logResult(tier: Tier, r: Result) {
  if (!r.ok) {
    // eslint-disable-next-line no-console
    console.error(`  [${tier}] ERROR: ${r.error}`);
    return;
  }
  if (r.skippedReason) {
    // eslint-disable-next-line no-console
    console.log(`  [${tier}] skipped (${r.skippedReason})`);
    return;
  }
  // eslint-disable-next-line no-console
  console.log(
    `  [${tier}] doc #${r.consolidatedDocumentId} — ${r.topics} topics from ${r.sourceCount} source(s)`,
  );
}

async function consolidateOne(tier: Tier, backfill: boolean) {
  if (!backfill) {
    const w = defaultWindow(tier, Date.now());
    logResult(tier, await consolidateTier({ tier, windowStart: w.start, windowEnd: w.end }));
    return;
  }
  const oldest = db
    .prepare(
      `SELECT MIN(captured_at) AS m FROM documents
       WHERE source='web_brain' AND captured_at IS NOT NULL`,
    )
    .get() as { m: number | null };
  if (!oldest?.m) {
    // eslint-disable-next-line no-console
    console.log(`  [${tier}] no captures to backfill`);
    return;
  }
  const windows = alignedWindows(tier, oldest.m, Date.now());
  // eslint-disable-next-line no-console
  console.log(`[${tier}] backfilling ${windows.length} window(s)…`);
  for (const w of windows) {
    logResult(tier, await consolidateTier({ tier, windowStart: w.start, windowEnd: w.end }));
  }
}

async function main() {
  ensureSchema();
  const args = process.argv.slice(2);
  const backfill = args.includes("--backfill");
  const which = args.find((a) => !a.startsWith("--")) ?? "all";
  const tiers: Tier[] =
    which === "all"
      ? ["daily", "weekly", "monthly"]
      : ([which] as Tier[]).filter((t) => ["daily", "weekly", "monthly"].includes(t));
  if (tiers.length === 0) {
    throw new Error(`unknown tier "${which}" — use daily|weekly|monthly|all`);
  }
  // eslint-disable-next-line no-console
  console.log(`Consolidating ${tiers.join(", ")}${backfill ? " (backfill)" : ""}…`);
  for (const t of tiers) await consolidateOne(t, backfill);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  });
