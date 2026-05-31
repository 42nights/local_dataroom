import { captureApi, searchApi, chatApi, AuthError } from "./api/client";
import { clientScrub } from "./scrubber/client-scrub";
import { isDenylisted } from "./shared/denylist";
import {
  enqueueCapture,
  drainQueue,
  removeFromQueue,
  getQueueCount,
  getSettings,
  saveSettings,
} from "./shared/storage";
import { logger } from "./shared/logger";
import type { BackgroundMessage, ContentMessage, Capture } from "./shared/types";

// ─── Constants ───────────────────────────────────────────────────────────────

const FLUSH_INTERVAL_MS = 60_000; // 60 seconds
const FLUSH_BATCH_THRESHOLD = 50;

// ─── Flush queue to backend ───────────────────────────────────────────────────

let flushing = false;

async function flushQueue(): Promise<void> {
  if (flushing) return;
  flushing = true;

  try {
    const { items } = await drainQueue(FLUSH_BATCH_THRESHOLD);
    if (items.length === 0) return;

    const settings = await getSettings();
    if (!settings.token) {
      logger.warn("No token set — skipping flush");
      return;
    }

    const toRemove: number[] = [];

    for (const item of items) {
      try {
        const res = await captureApi(item as Capture);
        if (res.dropped) {
          logger.warn("Backend dropped capture (sensitive):", item.url);
        } else {
          logger.debug("Flushed capture:", item.url, "doc:", res.documentId);
        }
        // Remove regardless — dropped or not, we don't retry
        if (item.id !== undefined) toRemove.push(item.id);
      } catch (err) {
        if (err instanceof AuthError) {
          logger.error("Auth error during flush — stopping");
          break;
        }
        logger.warn("Failed to send capture, will retry:", (err as Error).message);
        // Leave in queue for next flush
      }
    }

    if (toRemove.length > 0) {
      await removeFromQueue(toRemove);
    }
  } finally {
    flushing = false;
  }
}

// ─── Process an incoming capture from content script ─────────────────────────

async function handleCapture(
  raw: Omit<Capture, "mode" | "capturedAt">,
  senderTabIncognito = false
): Promise<{ queued: boolean; reason?: string; redactionCount?: number }> {
  const settings = await getSettings();

  if (settings.paused) return { queued: false, reason: "paused" };
  if (senderTabIncognito) return { queued: false, reason: "incognito" };
  if (isDenylisted(raw.url, settings.denylist)) {
    return { queued: false, reason: "denylisted" };
  }

  // Client-side scrub
  const { scrubbed, redactionCount, dropped } = clientScrub(raw.text);
  if (dropped) {
    logger.warn("Client scrubber dropped capture — too many redactions:", raw.url);
    return { queued: false, reason: "sensitive" };
  }

  const capture: Omit<import("./shared/types").BufferedCapture, "id"> = {
    url: raw.url,
    title: raw.title,
    text: scrubbed,
    highlights: raw.highlights,
    note: raw.note,
    capturedAt: Date.now(),
    mode: settings.mode,
    queuedAt: Date.now(),
    retries: 0,
  };

  // LOCAL mode: compress before queuing
  if (settings.mode === "local") {
    try {
      const { compress } = await import("./webllm/local-compressor");
      const compressed = await compress(scrubbed);
      capture.compressed = compressed;
    } catch (err) {
      logger.warn("Local compression failed, falling back to cloud:", (err as Error).message);
      capture.mode = "cloud";
    }
  }

  await enqueueCapture(capture);

  // Trigger immediate flush if threshold reached
  const count = await getQueueCount();
  if (count >= FLUSH_BATCH_THRESHOLD) {
    flushQueue().catch(logger.error);
  }

  return { queued: true, redactionCount };
}

// ─── Message handling ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(
  (
    msg: ContentMessage | BackgroundMessage,
    sender,
    sendResponse: (response: unknown) => void
  ) => {
    const incognito = sender.tab?.incognito ?? false;

    if (msg.type === "CAPTURE") {
      handleCapture(msg.capture, incognito)
        .then((result) => sendResponse({ ok: true, data: result }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true; // async
    }

    if (msg.type === "SAVE_PAGE_CMD") {
      // Re-sent by content script when hotkey fires, with optional note
      handleCapture(
        {
          url: sender.tab?.url ?? "",
          title: sender.tab?.title ?? "",
          text: "",
          note: msg.note,
        },
        incognito
      )
        .then((result) => sendResponse({ ok: true, data: result }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === "SEARCH") {
      searchApi(msg.query, msg.limit ?? 8)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === "CHAT") {
      chatApi(msg.question, msg.history ?? [])
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === "GET_SETTINGS") {
      getSettings()
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === "SET_SETTINGS") {
      saveSettings(msg.partial)
        .then(() => sendResponse({ ok: true, data: null }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === "GET_QUEUE_COUNT") {
      getQueueCount()
        .then((count) => sendResponse({ ok: true, data: count }))
        .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    return false;
  }
);

// ─── Keyboard command (Cmd+Shift+B) ──────────────────────────────────────────

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "save-page") return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || tab.incognito) return;

  // Ask the content script to extract readable text and send it back
  chrome.tabs
    .sendMessage(tab.id, { type: "EXTRACT_AND_SAVE" })
    .catch((err: Error) => logger.warn("Could not reach content script:", err.message));
});

// ─── Periodic flush ───────────────────────────────────────────────────────────

setInterval(() => {
  flushQueue().catch(logger.error);
}, FLUSH_INTERVAL_MS);

// Also flush once on startup
flushQueue().catch(logger.error);

logger.info("Background service worker started");
