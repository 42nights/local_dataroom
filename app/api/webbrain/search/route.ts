import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { authExtension } from "@/lib/auth/extension";
import { searchWebBrain } from "@/lib/webbrain/search";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  ensureSchema();
  if (!authExtension(req)) {
    return NextResponse.json({ error: "invalid or missing token" }, { status: 401 });
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ error: "q required" }, { status: 400 });
  }
  const limitRaw = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 25) : 8;

  try {
    const hits = await searchWebBrain(q, { limit });
    return NextResponse.json({
      results: hits.map((h) => ({
        chunkId: h.chunkId,
        documentId: h.documentId,
        url: h.url,
        title: h.title,
        tier: h.tier,
        capturedAt: h.capturedAt,
        excerpt: h.excerpt,
        score: h.score,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
