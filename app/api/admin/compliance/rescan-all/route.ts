import { NextRequest, NextResponse } from "next/server";
import { convex } from "@/lib/db";
import { rescanDocument, complianceSummary } from "@/lib/compliance";
import { audit } from "@/lib/audit";
import { adminAuthorized } from "@/lib/auth/secret";
import { api } from "@/convex/_generated/api";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  if (!adminAuthorized(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const ids = await convex.query(api.documents.listReadyDocumentIds, {});

  const jobId = `rescan-${Date.now()}`;
  let scanned = 0;
  for (const id of ids) {
    const r = await rescanDocument(id);
    if (r) scanned++;
  }

  await audit("compliance-rescan-all", "corpus", jobId, { scanned });

  return NextResponse.json({
    ok: true,
    job_id: jobId,
    scanned,
    summary: await complianceSummary(),
  });
}
