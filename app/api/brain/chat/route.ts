import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { answerWebBrain, toWire } from "@/lib/webbrain/chat";
import { audit } from "@/lib/audit";
import type { ChatHistory } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Dashboard-side Web Brain chat (the /brain page). Unlike the extension's
 * /api/webbrain/chat it takes NO Bearer token — it's gated by the app's
 * passcode like the rest of the dashboard. Stateless: history is passed by the
 * client (no thread persistence in v0).
 */
export async function POST(req: NextRequest) {
  ensureSchema();
  const body = (await req.json().catch(() => ({}))) as {
    question?: string;
    history?: ChatHistory;
  };
  const question = body.question?.trim();
  if (!question) {
    return NextResponse.json({ error: "question required" }, { status: 400 });
  }
  if (question.length > 4000) {
    return NextResponse.json({ error: "question too long" }, { status: 400 });
  }
  const history = Array.isArray(body.history)
    ? body.history
        .filter(
          (m): m is { role: "user" | "assistant"; content: string } =>
            (m?.role === "user" || m?.role === "assistant") &&
            typeof m?.content === "string",
        )
        .slice(-6)
    : [];

  audit("webbrain_chat", "query", question.slice(0, 80), { source: "dashboard" });

  try {
    return NextResponse.json(toWire(await answerWebBrain(question, history)));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
