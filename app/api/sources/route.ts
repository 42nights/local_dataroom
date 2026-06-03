import { NextResponse } from "next/server";
import { listDocuments } from "@/lib/ingest";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ sources: await listDocuments() });
}
