import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { authExtension } from "@/lib/auth/extension";
import { ingestCapture, type CaptureInput } from "@/lib/webbrain/capture";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  ensureSchema();
  if (!authExtension(req)) {
    return NextResponse.json({ error: "invalid or missing token" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as Partial<CaptureInput>;
  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json({ error: "url required" }, { status: 400 });
  }
  const mode = body.mode === "local" ? "local" : "cloud";
  if (mode === "local" && !body.compressed?.trim()) {
    return NextResponse.json(
      { error: "local mode requires a `compressed` payload" },
      { status: 400 },
    );
  }
  if (mode === "cloud" && !body.text?.trim()) {
    return NextResponse.json({ error: "text required in cloud mode" }, { status: 400 });
  }

  try {
    const result = await ingestCapture({
      url,
      title: body.title ?? url,
      text: body.text ?? "",
      highlights: Array.isArray(body.highlights) ? body.highlights : undefined,
      note: typeof body.note === "string" ? body.note : undefined,
      capturedAt: typeof body.capturedAt === "number" ? body.capturedAt : Date.now(),
      mode,
      compressed: typeof body.compressed === "string" ? body.compressed : undefined,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
