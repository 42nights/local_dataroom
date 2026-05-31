import { logger } from "../shared/logger";

const CONTEXT_CHARS = 100;
const MIN_SELECTION_LEN = 10;

export function initSelectionCapture(): void {
  document.addEventListener("mouseup", () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;

    const selected = selection.toString().trim();
    if (selected.length < MIN_SELECTION_LEN) return;

    // Get surrounding context from the anchor node
    const anchorNode = selection.anchorNode;
    let context = "";
    if (anchorNode?.textContent) {
      const full = anchorNode.textContent;
      const offset = selection.anchorOffset;
      const before = full.slice(Math.max(0, offset - CONTEXT_CHARS), offset);
      const end = offset + selected.length;
      const after = full.slice(end, end + CONTEXT_CHARS);
      context = before + selected + after;
    }

    chrome.runtime
      .sendMessage({
        type: "CAPTURE",
        capture: {
          url: location.href,
          title: document.title,
          text: context || selected,
          highlights: [selected],
        },
      })
      .catch((err: Error) =>
        logger.warn("Selection capture send failed:", err.message)
      );
  });
}
