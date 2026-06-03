import { NextResponse } from "next/server";
import { complianceSummary } from "@/lib/compliance";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(await complianceSummary());
}
