"use client";

// Client component: needs useState for chat history + loading, event handlers
// for submit/followup, and direct fetch to /api/brain/chat.

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ComposeBox } from "@/components/ComposeBox";
import { BrainCitationCard, type BrainCitationData } from "@/components/BrainCitationCard";
import { InlineMarkdown } from "@/components/InlineMarkdown";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Loader2, Brain } from "lucide-react";

type Confidence = "high" | "medium" | "low" | "none";

type BrainResponse = {
  answerable: boolean;
  answer: string;
  citations: BrainCitationData[];
  confidence: Confidence;
  followups: string[];
};

type HistoryEntry = {
  role: "user" | "assistant";
  content: string;
};

type TurnUser = {
  type: "user";
  id: number;
  content: string;
};

type TurnAssistant = {
  type: "assistant";
  id: number;
  status: "pending" | "complete" | "error";
  data: BrainResponse | null;
  error: string | null;
};

type Turn = TurnUser | TurnAssistant;

const CONFIDENCE_STYLES: Record<Confidence, string> = {
  high: "bg-emerald-100 text-emerald-700",
  medium: "bg-amber-100 text-amber-700",
  low: "bg-red-100 text-red-700",
  none: "bg-muted text-muted-foreground",
};

const EXAMPLE_PROMPTS = [
  "What did I read about AI this week?",
  "Summarize what I researched recently",
  "What were the key conclusions from those articles?",
];

export default function BrainPage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, sending]);

  async function ask(question: string) {
    if (sending) return;
    setSending(true);

    const userId = Date.now();
    const asstId = userId + 1;

    setTurns((prev) => [
      ...prev,
      { type: "user", id: userId, content: question },
      { type: "assistant", id: asstId, status: "pending", data: null, error: null },
    ]);

    try {
      const res = await fetch("/api/brain/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history }),
      });

      if (!res.ok) {
        await res.json().catch(() => ({}));
        throw new Error("Couldn't search your browsing memory right now.");
      }

      const data = (await res.json()) as BrainResponse;

      setTurns((prev) =>
        prev.map((t) =>
          t.id === asstId
            ? { type: "assistant", id: asstId, status: "complete", data, error: null }
            : t,
        ),
      );

      setHistory((prev) => [
        ...prev,
        { role: "user", content: question },
        { role: "assistant", content: data.answer },
      ]);
    } catch (err) {
      console.error("[brain] chat request failed:", err);
      const message = "Couldn't search your browsing memory right now.";
      toast.error(message);
      setTurns((prev) =>
        prev.map((t) =>
          t.id === asstId
            ? { type: "assistant", id: asstId, status: "error", data: null, error: message }
            : t,
        ),
      );
    } finally {
      setSending(false);
    }
  }

  const isEmpty = turns.length === 0;

  return (
    <AppShell>
      <div className="flex flex-col h-screen">
        <header className="border-b border-border px-8 py-4">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5 text-primary" />
            <div>
              <div className="font-serif text-lg leading-tight">Your Brain</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Search your browsing memory
              </div>
            </div>
          </div>
        </header>

        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-8 py-8"
        >
          {isEmpty ? (
            <div className="max-w-xl mx-auto mt-16 space-y-8">
              <div className="text-center space-y-2">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mb-2">
                  <Brain className="h-6 w-6 text-primary" />
                </div>
                <h2 className="font-serif text-2xl tracking-tight">
                  Ask your browsing memory
                </h2>
                <p className="text-sm text-muted-foreground">
                  Questions are answered from pages you've visited and captured
                  through the Web Brain extension.
                </p>
              </div>

              <div className="space-y-2">
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void ask(prompt)}
                    disabled={sending}
                    className="w-full text-left px-4 py-3 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {turns.map((turn) => {
                if (turn.type === "user") {
                  return (
                    <div key={turn.id} className="flex justify-end animate-fade-in">
                      <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-foreground text-background px-4 py-2.5 text-sm whitespace-pre-wrap">
                        {turn.content}
                      </div>
                    </div>
                  );
                }

                if (turn.status === "pending") {
                  return (
                    <div key={turn.id} className="flex animate-fade-in">
                      <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Searching your browsing memory…
                      </div>
                    </div>
                  );
                }

                if (turn.status === "error") {
                  return (
                    <div key={turn.id} className="flex animate-fade-in">
                      <div className="text-sm text-red-600">{turn.error}</div>
                    </div>
                  );
                }

                const { data } = turn;
                if (!data) return null;

                return (
                  <div key={turn.id} className="flex animate-fade-in">
                    <div className="max-w-[85%] space-y-3">
                      {!data.answerable && (
                        <Badge variant="outline">Not in your browsing history</Badge>
                      )}

                      <div className="text-sm leading-relaxed whitespace-pre-wrap">
                        <InlineMarkdown>{data.answer}</InlineMarkdown>
                      </div>

                      {data.confidence && data.confidence !== "none" && (
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
                              CONFIDENCE_STYLES[data.confidence],
                            )}
                          >
                            {data.confidence} confidence
                          </span>
                        </div>
                      )}

                      {data.citations.length > 0 && (
                        <div className="space-y-2 pt-1">
                          {data.citations.map((c, i) => (
                            <BrainCitationCard
                              key={i}
                              citation={c}
                              index={i + 1}
                            />
                          ))}
                        </div>
                      )}

                      {data.followups.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {data.followups.map((f, i) => (
                            <button
                              key={i}
                              type="button"
                              disabled={sending}
                              onClick={() => void ask(f)}
                              className="text-xs rounded-full border border-border px-3 py-1 hover:bg-muted transition-colors disabled:opacity-50"
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t border-border px-8 py-4">
          <div className="max-w-3xl mx-auto">
            <ComposeBox
              autofocus
              disabled={sending}
              placeholder="Ask about something you've read…"
              onSubmit={(q) => ask(q)}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
