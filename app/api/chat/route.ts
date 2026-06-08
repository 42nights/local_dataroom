import { NextRequest, NextResponse } from "next/server";
import {
  appendMessage,
  createThread,
  getRecentHistory,
  getThread,
  touchThread,
} from "@/lib/chat-db";
import { answerQuestion } from "@/lib/search";
import { audit } from "@/lib/audit";
import { emitDeploymentEvent } from "@/lib/castle/events";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    threadId?: number;
    message?: string;
  };
  const message = body.message?.trim();
  if (!message) {
    return NextResponse.json({ error: "message required" }, { status: 400 });
  }
  if (message.length > 4000) {
    return NextResponse.json({ error: "message too long" }, { status: 400 });
  }

  let threadId = body.threadId;
  if (!threadId || !(await getThread(threadId))) {
    threadId = await createThread(message.slice(0, 80));
  } else {
    const existing = (await getThread(threadId))!;
    if (!existing.title || existing.title === "New chat") {
      await touchThread(threadId, message.slice(0, 80));
    } else {
      await touchThread(threadId);
    }
  }

  await appendMessage({
    threadId,
    role: "user",
    content: message,
    status: "complete",
  });
  await audit("ask", "thread", threadId, { length: message.length });

  const history = (await getRecentHistory(threadId, 6)).slice(0, -1);

  try {
    const result = await answerQuestion(message, history);
    const assistantId = await appendMessage({
      threadId,
      role: "assistant",
      content: result.answer,
      status: "complete",
      answerable: result.answerable,
      confidence: result.confidence,
      citations: result.citationsWithDoc,
      followups: result.followups,
      promptVersion: result.promptVersion,
    });

    void emitDeploymentEvent({
      kind: "chat_answered",
      thread_id: String(threadId),
      citation_count: result.citationsWithDoc.length,
      answerable: result.answerable,
    });

    return NextResponse.json({
      threadId,
      assistantMessageId: assistantId,
      answer: result.answer,
      answerable: result.answerable,
      confidence: result.confidence,
      citations: result.citationsWithDoc,
      followups: result.followups,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[chat] answerQuestion failed:", errMsg);
    const userFacing = "Something went wrong generating an answer. Please try again.";
    const assistantId = await appendMessage({
      threadId,
      role: "assistant",
      content: userFacing,
      status: "error",
      errorMessage: errMsg,
    });
    return NextResponse.json(
      { threadId, assistantMessageId: assistantId, error: userFacing },
      { status: 500 },
    );
  }
}
