import { NextRequest, NextResponse } from "next/server";
import { rescanDocument } from "@/lib/compliance";
import { audit } from "@/lib/audit";
import { adminAuthorized } from "@/lib/auth/secret";

export const runtime = "nodejs";

function parseId(s: string): number | null {
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!adminAuthorized(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const docId = parseId(id);
  if (!docId) return NextResponse.json({ error: "bad id" }, { status: 400 });

  const result = await rescanDocument(docId);
  if (!result) return NextResponse.json({ error: "not found" }, { status: 404 });

  await audit("compliance-rescan", "document", docId, {
    severity: result.severity,
    labels: result.labels,
  });

  return NextResponse.json({
    ok: true,
    document_id: docId,
    labels: result.labels,
    severity: result.severity,
    findings: result.findings.length,
  });
}
