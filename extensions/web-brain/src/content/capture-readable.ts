import { Readability } from "@mozilla/readability";
import DOMPurify from "dompurify";
import { logger } from "../shared/logger";

const DWELL_MS = 5000; // 5 seconds before capturing

function isNoIndex(): boolean {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="robots"]'
  );
  if (!meta) return false;
  return meta.content.toLowerCase().includes("noindex");
}

function isInputFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || (el as HTMLElement).isContentEditable;
}

export function initReadableCapture(): void {
  // Only run on top-level frame
  if (window !== window.top) return;

  const timer = setTimeout(() => {
    if (document.hidden) return;
    if (isNoIndex()) {
      logger.debug("Skipping noindex page:", location.href);
      return;
    }
    if (isInputFocused()) {
      logger.debug("Skipping — input focused");
      return;
    }

    try {
      // Clone document to avoid Readability mutating the live DOM
      const docClone = document.cloneNode(true) as Document;
      const reader = new Readability(docClone);
      const article = reader.parse();

      if (!article?.textContent) {
        logger.debug("Readability returned nothing for:", location.href);
        return;
      }

      // Sanitize before sending
      const sanitized = DOMPurify.sanitize(article.textContent, {
        ALLOWED_TAGS: [],
        ALLOWED_ATTR: [],
      });

      chrome.runtime.sendMessage({
        type: "CAPTURE",
        capture: {
          url: location.href,
          title: article.title || document.title,
          text: sanitized.slice(0, 50_000), // hard cap
        },
      });
    } catch (err) {
      logger.warn("Readable capture failed:", (err as Error).message);
    }
  }, DWELL_MS);

  // Cancel if user leaves before dwell completes
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(timer);
  }, { once: true });
}
