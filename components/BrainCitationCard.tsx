"use client";

import { cn } from "@/lib/utils";
import { InlineMarkdown } from "./InlineMarkdown";

type Tier = "realtime" | "daily" | "weekly" | "monthly" | string | null;

const TIER_STYLES: Record<string, string> = {
  realtime: "bg-emerald-100 text-emerald-700",
  daily: "bg-sky-100 text-sky-700",
  weekly: "bg-violet-100 text-violet-700",
  monthly: "bg-amber-100 text-amber-700",
};

function tierStyle(tier: Tier): string {
  if (!tier) return "bg-muted text-muted-foreground";
  return TIER_STYLES[tier] ?? "bg-muted text-muted-foreground";
}

function formatCaptureDate(ms: number | null): string {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export type BrainCitationData = {
  url: string | null;
  title?: string;
  tier: Tier;
  capturedAt: number | null;
  quote: string;
  whyRelevant: string;
};

export function BrainCitationCard({
  citation,
  index,
}: {
  citation: BrainCitationData;
  index: number;
}) {
  const { url, title, tier, capturedAt, quote, whyRelevant } = citation;
  const displayTitle = title ?? url ?? "Unknown source";

  return (
    <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 space-y-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0 inline-flex items-center justify-center w-5 h-5 rounded-full bg-foreground text-background text-[10px] font-semibold">
            {index}
          </span>
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate text-foreground hover:text-primary transition-colors font-medium"
              title={displayTitle}
            >
              {displayTitle}
            </a>
          ) : (
            <span className="truncate font-medium text-foreground" title={displayTitle}>
              {displayTitle}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {tier && (
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
                tierStyle(tier),
              )}
            >
              {tier}
            </span>
          )}
          {capturedAt && (
            <span className="text-[11px] text-muted-foreground whitespace-nowrap">
              {formatCaptureDate(capturedAt)}
            </span>
          )}
        </div>
      </div>

      {quote && (
        <blockquote className="border-l-2 border-border pl-3 text-[12px] text-muted-foreground leading-relaxed italic">
          <InlineMarkdown>{quote}</InlineMarkdown>
        </blockquote>
      )}

      {whyRelevant && (
        <p className="text-[12px] text-muted-foreground leading-relaxed">
          <InlineMarkdown>{whyRelevant}</InlineMarkdown>
        </p>
      )}
    </div>
  );
}
