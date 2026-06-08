import { NextRequest, NextResponse } from "next/server";
import { complianceSummary } from "@/lib/compliance";
import { adminAuthorized } from "@/lib/auth/secret";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!adminAuthorized(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return NextResponse.json(await complianceSummary());
}
