import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { secretAuthorized } from "@/lib/auth/secret";
import {
  consolidateTier,
  defaultWindow,
  type Tier,
} from "@/lib/webbrain/consolidate";

export const runtime = "nodejs";
export const maxDuration = 300;

const TIERS: Tier[] = ["daily", "weekly", "monthly"];

/**
 * Cron-fired tier consolidation. Auth: CRON_SECRET via the `Authorization:
 * Bearer` header (Vercel cron injects this when CRON_SECRET is set) or the
 * `x-cron-secret` header. Never via query string — URLs leak into access logs.
 * If CRON_SECRET is unset/empty (local dev), open.
 *
 * Vercel cron uses GET with `?tier=daily`; manual/admin calls can POST a body
 * with an explicit window for backfill.
 */
function authorized(req: NextRequest): boolean {
  return secretAuthorized(req, process.env.CRON_SECRET);
}

function isTier(t: unknown): t is Tier {
  return TIERS.includes(t as Tier);
}

async function run(
  tier: Tier,
  windowStart: number | undefined,
  windowEnd: number | undefined,
) {
  const w =
    windowStart != null && windowEnd != null
      ? { start: windowStart, end: windowEnd }
      : defaultWindow(tier, Date.now());
  return consolidateTier({ tier, windowStart: w.start, windowEnd: w.end });
}

export async function GET(req: NextRequest) {
  ensureSchema();
  if (!authorized(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const tier = new URL(req.url).searchParams.get("tier");
  if (!isTier(tier)) {
    return NextResponse.json(
      { error: "tier must be daily|weekly|monthly" },
      { status: 400 },
    );
  }
  const result = await run(tier, undefined, undefined);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST(req: NextRequest) {
  ensureSchema();
  if (!authorized(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    tier?: string;
    windowStart?: number;
    windowEnd?: number;
  };
  if (!isTier(body.tier)) {
    return NextResponse.json(
      { error: "tier must be daily|weekly|monthly" },
      { status: 400 },
    );
  }
  const result = await run(body.tier, body.windowStart, body.windowEnd);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
