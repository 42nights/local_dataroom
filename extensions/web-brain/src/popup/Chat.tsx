import { useState, useRef, useEffect } from "react";
import type { ChatMessage, ChatResponse, Citation } from "../shared/types";

function sendBgMessage<T>(msg: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res: { ok: true; data: T } | { ok: false; error: string }) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message ?? "Unknown error" });
      } else {
        resolve(res);
      }
    });
  });
}

function tierColor(tier: string): string {
  const TIER_COLORS: Record<string, string> = {
    hot: "#ff6b5e",
    warm: "#ffb347",
    cold: "#5eb4ff",
  };
  return TIER_COLORS[tier.toLowerCase()] ?? "#9e8e8a";
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const CONFIDENCE_COLOR: Record<string, string> = {
  high: "#4ade80",
  medium: "#ffb347",
  low: "#ff6b5e",
  none: "#6e6068",
};

interface DisplayMessage {
  role: "user" | "assistant";
  content: string;
  response?: ChatResponse;
  error?: string;
}

export function Chat() {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send() {
    const q = input.trim();
    if (!q || loading) return;

    const history: ChatMessage[] = messages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setLoading(true);

    const res = await sendBgMessage<ChatResponse>({
      type: "CHAT",
      question: q,
      history,
    });

    setLoading(false);

    if (!res.ok) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.error, error: res.error },
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      { role: "assistant", content: res.data.answer, response: res.data },
    ]);
  }

  function useFollowup(q: string) {
    setInput(q);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "460px" }}>
      {/* Messages */}
      <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px" }}>
        {messages.length === 0 && (
          <p style={{ color: "#6e6068", fontSize: "12px", textAlign: "center", marginTop: "40px" }}>
            Ask anything about your browsing history.
          </p>
        )}

        {messages.map((m, i) => (
          <div key={i} style={{ marginBottom: "14px" }}>
            {m.role === "user" ? (
              <div style={{
                background: "#1e1a1b",
                borderRadius: "10px 10px 3px 10px",
                padding: "8px 12px",
                color: "#e8e3e0",
                fontSize: "13px",
                maxWidth: "85%",
                marginLeft: "auto",
                wordBreak: "break-word",
              }}>
                {m.content}
              </div>
            ) : (
              <div>
                {m.error ? (
                  <div style={{ background: "#ff6b5e18", border: "1px solid #ff6b5e40", borderRadius: "8px", padding: "8px 12px", color: "#ff6b5e", fontSize: "12px" }}>
                    {m.error}
                  </div>
                ) : (
                  <>
                    {/* Confidence + unanswerable */}
                    {m.response && !m.response.answerable && (
                      <div style={{ color: "#6e6068", fontSize: "11px", marginBottom: "6px", fontStyle: "italic" }}>
                        Not enough context in your history to answer this fully.
                      </div>
                    )}
                    <div style={{ fontSize: "13px", color: "#e8e3e0", lineHeight: 1.6, marginBottom: m.response?.citations.length ? "8px" : 0 }}>
                      {m.content}
                    </div>

                    {/* Confidence badge */}
                    {m.response && (
                      <div style={{ marginBottom: m.response.citations.length ? "8px" : 0 }}>
                        <span style={{
                          fontSize: "10px",
                          fontWeight: 600,
                          letterSpacing: "0.06em",
                          color: CONFIDENCE_COLOR[m.response.confidence],
                          background: `${CONFIDENCE_COLOR[m.response.confidence]}18`,
                          padding: "1px 6px",
                          borderRadius: "4px",
                          textTransform: "uppercase",
                        }}>
                          {m.response.confidence} confidence
                        </span>
                      </div>
                    )}

                    {/* Citations */}
                    {m.response?.citations.length ? (
                      <div style={{ marginBottom: "8px" }}>
                        <div style={{ color: "#6e6068", fontSize: "10px", marginBottom: "4px", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                          Sources
                        </div>
                        {m.response.citations.map((c: Citation, ci: number) => (
                          <CitationChip key={ci} citation={c} />
                        ))}
                      </div>
                    ) : null}

                    {/* Follow-ups */}
                    {m.response?.followups.length ? (
                      <div>
                        {m.response.followups.map((f, fi) => (
                          <button
                            key={fi}
                            onClick={() => useFollowup(f)}
                            style={{
                              display: "block",
                              width: "100%",
                              textAlign: "left",
                              background: "#141011",
                              border: "1px solid #2a2426",
                              borderRadius: "6px",
                              padding: "5px 9px",
                              color: "#9e8e8a",
                              fontSize: "11px",
                              cursor: "pointer",
                              marginBottom: "4px",
                            }}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div style={{ color: "#6e6068", fontSize: "12px", marginBottom: "8px" }}>
            Thinking…
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{ padding: "10px 16px", borderTop: "1px solid #1e1a1b" }}>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: "flex", gap: "6px" }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your history…"
            aria-label="Chat input"
            disabled={loading}
            style={{
              flex: 1,
              background: "#141011",
              border: "1px solid #2a2426",
              borderRadius: "8px",
              padding: "8px 12px",
              color: "#e8e3e0",
              fontSize: "13px",
              outline: "none",
              opacity: loading ? 0.6 : 1,
            }}
            onFocus={(e) => { (e.target as HTMLInputElement).style.borderColor = "#ff6b5e"; }}
            onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = "#2a2426"; }}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send"
            style={{
              background: "#ff6b5e",
              border: "none",
              borderRadius: "8px",
              padding: "8px 14px",
              color: "#fff",
              fontSize: "12px",
              fontWeight: 600,
              cursor: loading || !input.trim() ? "not-allowed" : "pointer",
              opacity: loading || !input.trim() ? 0.4 : 1,
            }}
          >
            ↑
          </button>
        </form>
      </div>
    </div>
  );
}

function CitationChip({ citation }: { citation: Citation }) {
  return (
    <a
      href={citation.url}
      target="_blank"
      rel="noreferrer"
      title={citation.whyRelevant}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "6px",
        padding: "5px 8px",
        background: "#141011",
        border: "1px solid #2a2426",
        borderRadius: "6px",
        marginBottom: "4px",
        textDecoration: "none",
        color: "inherit",
      }}
    >
      <span style={{
        fontSize: "9px",
        fontWeight: 700,
        letterSpacing: "0.06em",
        color: tierColor(citation.tier),
        background: `${tierColor(citation.tier)}18`,
        padding: "1px 5px",
        borderRadius: "3px",
        textTransform: "uppercase",
        flexShrink: 0,
      }}>
        {citation.tier}
      </span>
      <span style={{ fontSize: "11px", color: "#e8e3e0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
        {citation.title}
      </span>
      <span style={{ fontSize: "10px", color: "#6e6068", flexShrink: 0 }}>
        {fmtDate(citation.capturedAt)}
      </span>
    </a>
  );
}
