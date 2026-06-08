import { NextRequest, NextResponse } from "next/server";
import { answerWebBrain, toWire } from "@/lib/webbrain/chat";
import { audit } from "@/lib/audit";
import type { ChatHistory } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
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

  await audit("webbrain_chat", "query", question.slice(0, 80), { source: "dashboard" });

  try {
    return NextResponse.json(toWire(await answerWebBrain(question, history)));
  } catch (err) {
    console.error("[brain/chat] answerWebBrain failed:", err);
    return NextResponse.json(
      { error: "Couldn't search your browsing memory right now." },
      { status: 500 },
    );
  }
}
