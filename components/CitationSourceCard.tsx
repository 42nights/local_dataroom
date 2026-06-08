"use client";

import { FileText, ExternalLink } from "lucide-react";
import Link from "next/link";
import type { PreviewCitation } from "./SourcePreviewSheet";
import type { Citation } from "@/lib/types";

type Props = {
  citations: Citation[];
  onOpen: (c: PreviewCitation) => void;
};

export function CitationSourceCards({ citations, onOpen }: Props) {
  if (citations.length === 0) return null;

  // Deduplicate by documentId so one card per source doc
  const seen = new Set<number | undefined>();
  const unique = citations.filter((c) => {
    const key = c.documentId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <div className="mt-4 space-y-1.5">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
        Sources
      </div>
      <div className="space-y-2">
        {unique.map((c, i) => (
          <SourceDocCard
            key={`${c.documentId ?? "doc"}-${c.sourceId}-${i}`}
            citation={c}
            onOpen={onOpen}
          />
        ))}
      </div>
    </div>
  );
}

function SourceDocCard({
  citation,
  onOpen,
}: {
  citation: Citation;
  onOpen: (c: PreviewCitation) => void;
}) {
  const preview: PreviewCitation = {
    sourceId: citation.sourceId,
    documentId: citation.documentId,
    chunkIndex: citation.chunkIndex,
    title: citation.title,
    quote: citation.quote,
    whyRelevant: citation.whyRelevant,
  };

  return (
    <div className="rounded-md border border-border bg-muted/20 hover:border-foreground/30 transition-colors">
      {/* Header row: doc icon + title + open links */}
      <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-2">
        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <button
          type="button"
          onClick={() => onOpen(preview)}
          className="flex-1 min-w-0 text-left text-sm font-medium hover:underline truncate"
        >
          {citation.title ?? "Untitled source"}
        </button>
        {citation.documentId && (
          <Link
            href={`/sources/${citation.documentId}`}
            className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
            title="Open full document"
          >
            <ExternalLink className="h-3 w-3" aria-hidden />
            <span>Open</span>
          </Link>
        )}
      </div>

      {/* Cited snippet */}
      {citation.quote && (
        <button
          type="button"
          onClick={() => onOpen(preview)}
          className="w-full text-left px-3 pb-2.5"
          aria-label={`View citation from ${citation.title ?? "source"}`}
        >
          <blockquote className="border-l-2 border-primary/50 pl-2.5 text-xs text-muted-foreground leading-relaxed line-clamp-3 italic">
            {citation.quote}
          </blockquote>
        </button>
      )}
    </div>
  );
}
