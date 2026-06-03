import { NextRequest, NextResponse } from "next/server";
import { getDocument } from "@/lib/ingest";
import { getChunkWithContext } from "@/lib/vector";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string; idx: string }> },
) {
  const { id, idx } = await ctx.params;
  const docId = Number(id);
  const chunkIdx = Number(idx);
  if (!Number.isFinite(docId) || !Number.isFinite(chunkIdx)) {
    return NextResponse.json({ error: "bad params" }, { status: 400 });
  }
  const doc = await getDocument(docId);
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });
  const surrounding = await getChunkWithContext(docId, chunkIdx, 1, 1);
  return NextResponse.json({
    title: doc.title,
    targetIndex: chunkIdx,
    surrounding,
  });
}
