# Web Brain

Chrome extension (Manifest V3) for the 42nights dataroom. Captures your browsing history, lets you search and chat with it via the dataroom backend.

## Load unpacked

1. `npm install && npm run build` in this directory.
2. Open Chrome → `chrome://extensions` → enable **Developer mode**.
3. Click **Load unpacked** → select the `dist/` folder.

## Connect to the backend

1. Open the extension popup → **Settings** tab.
2. Set **Backend URL** (default `http://localhost:3000`).
3. Click **Connect** — a tab opens at `{base}/extension/connect`. Sign in there.
4. Copy the token shown on that page.
5. Paste it into the **Paste token** field → **Save settings**.

The extension stores the token in `chrome.storage.local` under `wb_token`.

## Cloud vs Local mode

Toggle in the popup header or Settings.

- **Cloud** — raw extracted text is sent to the backend. Fast, no local GPU needed.
- **Local** — text is compressed in-browser first using Llama-3.2-1B via WebGPU (`@mlc-ai/web-llm`), then the compressed summary is sent. Requires WebGPU support and the `@mlc-ai/web-llm` package to be installed (it is NOT bundled by default — it's ~2GB of weights). First capture in local mode triggers model download.

## Capture behavior

- **Auto-capture** — 5 seconds after a page loads at idle, Readability extracts the article text and queues it.
- **Selection capture** — select text on any page; it's queued immediately.
- **Hotkey** — `Cmd+Shift+B` (Mac) / `Ctrl+Shift+B` (Windows/Linux) captures the current page on demand.

Captures are buffered in IndexedDB and flushed to the backend every 60s or when 50 items accumulate.

## Privacy rules (always enforced)

- Incognito tabs are never captured.
- Pages with `<meta name="robots" content="noindex">` are skipped.
- A default denylist blocks banking/financial domains (Chase, BofA, PayPal, etc.).
- Custom denylist patterns (glob format) can be added in Settings.
- Client-side PII scrubber redacts SSNs, credit cards, IBANs, API keys, emails, and US phone numbers before anything leaves the browser. Captures with > 5 redactions are dropped entirely.
- The **Pause** toggle in the header stops all capture instantly.
