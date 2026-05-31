import { Readability } from "@mozilla/readability";
import DOMPurify from "dompurify";
import { logger } from "../shared/logger";

export function initHotkeyCapture(): void {
  // Background sends this when the command fires
  chrome.runtime.onMessage.addListener((msg: { type: string }, _sender, sendResponse) => {
    if (msg.type !== "EXTRACT_AND_SAVE") return false;

    try {
      const docClone = document.cloneNode(true) as Document;
      const reader = new Readability(docClone);
      const article = reader.parse();

      const text = article?.textContent
        ? DOMPurify.sanitize(article.textContent, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })
        : document.body.innerText.slice(0, 50_000);

      chrome.runtime
        .sendMessage({
          type: "CAPTURE",
          capture: {
            url: location.href,
            title: article?.title || document.title,
            text: text.slice(0, 50_000),
          },
        })
        .then(() => sendResponse({ ok: true }))
        .catch((err: Error) => {
          logger.warn("Hotkey capture failed:", err.message);
          sendResponse({ ok: false, error: err.message });
        });
    } catch (err) {
      logger.warn("Hotkey extract failed:", (err as Error).message);
      sendResponse({ ok: false, error: (err as Error).message });
    }

    return true; // async
  });
}
