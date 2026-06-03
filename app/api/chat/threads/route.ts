import { NextRequest, NextResponse } from "next/server";
import { createThread, listThreads } from "@/lib/chat-db";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ threads: await listThreads() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { title?: string };
  const id = await createThread((body.title ?? "New chat").slice(0, 80));
  return NextResponse.json({ threadId: id });
}
