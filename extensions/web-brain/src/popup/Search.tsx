import { useState, useRef } from "react";
import type { SearchResult } from "../shared/types";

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

const TIER_COLORS: Record<string, string> = {
  hot: "#ff6b5e",
  warm: "#ffb347",
  cold: "#5eb4ff",
};

function tierColor(tier: string): string {
  return TIER_COLORS[tier.toLowerCase()] ?? "#9e8e8a";
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function Search() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function doSearch(q: string) {
    if (!q.trim()) return;
    setLoading(true);
    setError(null);
    setHasSearched(true);

    const res = await sendBgMessage<{ results: SearchResult[] }>({
      type: "SEARCH",
      query: q,
      limit: 8,
    });

    setLoading(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResults(res.data.results);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "12px 16px" }}>
      {/* Search input */}
      <form
        onSubmit={(e) => { e.preventDefault(); doSearch(query); }}
        style={{ marginBottom: "12px" }}
      >
        <div style={{ display: "flex", gap: "6px" }}>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your browsing history…"
            aria-label="Search query"
            style={{
              flex: 1,
              background: "#141011",
              border: "1px solid #2a2426",
              borderRadius: "8px",
              padding: "8px 12px",
              color: "#e8e3e0",
              fontSize: "13px",
              outline: "none",
            }}
            onFocus={(e) => { (e.target as HTMLInputElement).style.borderColor = "#ff6b5e"; }}
            onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = "#2a2426"; }}
          />
          <button
            type="submit"
            disabled={loading}
            aria-label="Search"
            style={{
              background: "#ff6b5e",
              border: "none",
              borderRadius: "8px",
              padding: "8px 14px",
              color: "#fff",
              fontSize: "12px",
              fontWeight: 600,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
              letterSpacing: "0.02em",
            }}
          >
            {loading ? "…" : "Go"}
          </button>
        </div>
      </form>

      {/* Error */}
      {error && (
        <div style={{ background: "#ff6b5e18", border: "1px solid #ff6b5e40", borderRadius: "8px", padding: "8px 12px", color: "#ff6b5e", fontSize: "12px", marginBottom: "10px" }}>
          {error}
        </div>
      )}

      {/* Results */}
      <div style={{ flex: 1, overflowY: "auto" }}>
        {!hasSearched && (
          <p style={{ color: "#6e6068", fontSize: "12px", textAlign: "center", marginTop: "40px" }}>
            Search across everything you&apos;ve browsed.
          </p>
        )}

        {hasSearched && !loading && results.length === 0 && !error && (
          <p style={{ color: "#6e6068", fontSize: "12px", textAlign: "center", marginTop: "40px" }}>
            No results found.
          </p>
        )}

        {results.map((r) => (
          <a
            key={r.chunkId}
            href={r.url}
            target="_blank"
            rel="noreferrer"
            style={{
              display: "block",
              padding: "10px 0",
              borderBottom: "1px solid #1e1a1b",
              textDecoration: "none",
              color: "inherit",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
              <span style={{
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.06em",
                color: tierColor(r.tier),
                background: `${tierColor(r.tier)}18`,
                padding: "1px 6px",
                borderRadius: "4px",
                textTransform: "uppercase",
                flexShrink: 0,
              }}>
                {r.tier}
              </span>
              <span style={{ color: "#9e8e8a", fontSize: "10px", flexShrink: 0 }}>
                {fmtDate(r.capturedAt)}
              </span>
              <span style={{
                color: "#6e6068",
                fontSize: "10px",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                flex: 1,
              }}>
                {new URL(r.url).hostname}
              </span>
            </div>
            <div style={{ fontWeight: 600, fontSize: "13px", color: "#e8e3e0", marginBottom: "3px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {r.title}
            </div>
            <div style={{ color: "#9e8e8a", fontSize: "11px", lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
              {r.excerpt}
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}
