import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { ensureSchema } from "@/lib/db/ensure";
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
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const bearer = (req.headers.get("authorization") ?? "").match(
    /^Bearer\s+(.+)$/i,
  )?.[1]?.trim();
  const header = req.headers.get("x-cron-secret") ?? undefined;
  return (
    (!!bearer && safeEqual(bearer, secret)) ||
    (!!header && safeEqual(header, secret))
  );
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
