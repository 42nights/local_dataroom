import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { authExtension } from "@/lib/auth/extension";
import { answerWebBrain, toWire } from "@/lib/webbrain/chat";
import { audit } from "@/lib/audit";
import type { ChatHistory } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  ensureSchema();
  if (!authExtension(req)) {
    return NextResponse.json({ error: "invalid or missing token" }, { status: 401 });
  }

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

  audit("webbrain_chat", "query", question.slice(0, 80), { length: question.length });

  try {
    return NextResponse.json(toWire(await answerWebBrain(question, history)));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
