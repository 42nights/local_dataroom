# Dataroom Template Handoff

Checklist and reference for standing up a new Dataroom tenant instance from the Castle template.

---

## Environment variables

### Required (cloud mode)

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | Embeddings via `text-embedding-3-small` (1536d). Required in cloud mode. |
| `ANTHROPIC_API_KEY` | Generation (Claude Opus 4.7) + compliance semantic pass (Claude Haiku 4.5). Unset = regex-only compliance. |
| `APP_PASSCODE` | Optional. Gates the whole app behind a single passcode at `/unlock`. Omit to bypass. |

### Mode control

| Variable | Values | Description |
|---|---|---|
| `LOCAL_MODE` | `true` | Fully local: routes to LM Studio + Ollama, blocks all non-localhost fetch, refuses to start with a cloud key set. Requires re-ingest after switching (dimension changes 1536→768). |
| `DATAROOM_MODE` | `local` | Non-breaking alias for `LOCAL_MODE=true`. Same behavior; prefer this in Castle deployments. |
| `DATAROOM_COMPLIANCE_LEVEL` | `standard` (default), `strict`, `off` | `standard` = regex + LLM Haiku pass. `off` = regex only, no Haiku calls during ingest (useful for cost-constrained tenants or when `ANTHROPIC_API_KEY` is absent). `strict` = same as standard currently; reserved for a future secondary pass. |

### Tenant / branding (all optional)

| Variable | Description |
|---|---|
| `DATAROOM_TENANT_SLUG` | Short identifier (e.g. `acme`). Enables tenant mode. Used as `user` in OpenAI and `metadata.user_id` in Anthropic requests for cost attribution. |
| `DATAROOM_TENANT_DISPLAY_NAME` | Human name shown in the app title and footer. Defaults to `"Dataroom"`. |
| `DATAROOM_TENANT_PUBLIC_URL` | Public URL of the deployment (e.g. `https://dataroom.acme.com`). Required in tenant mode. |
| `DATAROOM_LOGO_URL` | URL of the tenant logo. Used as the favicon. |
| `DATAROOM_PRIMARY_COLOR` | CSS color value (e.g. `#0066ff` or `hsl(220 90% 55%)`). Overrides `--tenant-primary` / `--brand-accent` site-wide. |

### Castle integration (all optional, required only when using Castle backlink)

| Variable | Description |
|---|---|
| `CASTLE_API_URL` | Base URL of the Castle API (e.g. `https://api.castle.42nights.com`). |
| `CASTLE_DEPLOYMENT_ID` | ID of this deployment in Castle. |
| `CASTLE_WEBHOOK_SECRET` | Sent as `x-castle-secret` on event POSTs. |

### Local model override (only when LOCAL_MODE / DATAROOM_MODE=local)

| Variable | Default | Description |
|---|---|---|
| `LOCAL_LLM_URL` | `http://127.0.0.1:1234/v1` | LM Studio OpenAI-compat endpoint. |
| `LOCAL_LLM_MODEL` | `google/gemma-4-e4b-it` | Model ID for generation. |
| `LOCAL_EMBED_URL` | `http://127.0.0.1:11434/api/embed` | Ollama embed endpoint (or `/v1/embeddings` for LM Studio). |
| `LOCAL_EMBED_MODEL` | `embeddinggemma` | 768-dim embedding model id. |

---

## First 60 seconds

1. Open the live URL (or `localhost:3000` locally after `npm run dev`).
2. If `APP_PASSCODE` is set you'll land at `/unlock` — enter the passcode.
3. Go to **Sources** (`/sources`). Click **Upload** and drop a PDF, DOCX, or TXT.
4. Wait for the status to flip to `ready` (page auto-refreshes). The document is chunked, embedded, and compliance-classified.
5. Click **New chat** (`/new-chat`). Ask a question about the document you just uploaded. You should get a grounded answer with numbered citation chips.
6. Click a citation chip to see the verbatim quote + surrounding chunk.

That's the full loop. If the answer is "I don't have information about that…" it means retrieval scored below threshold — try a question that matches text you know is in the doc.

---

## Failure modes

**"I don't have information about that"** — the retrieval score fell below `RETRIEVAL.topScoreMin` (0.3 cloud / 0.25 local). Check: (a) the document status is `ready`, not `error`; (b) the question uses terms present in the document; (c) in local mode, ensure the embedding server is running and the model matches `LOCAL_EMBED_MODEL`.

**Embedding dimension mismatch after mode switch** — Switching between cloud (1536d) and local (768d) modes with an existing database produces `local embed returned N-dim vectors, expected M`. Fix: `rm data/dataroom.db data/files/ && npm run migrate && npm run ingest:fixtures` (or re-upload your documents). Dimensions are locked to the first ingest.

**Passcode not working** — Confirm `APP_PASSCODE` in `.env.local` matches exactly (no trailing whitespace). The passcode check is `===`.

**Embedding cost spike on first ingest of a large corpus** — Each chunk calls OpenAI embeddings once. A 100-document corpus at ~8 chunks/doc is ~800 embedding calls. The second ingest of the same bytes is free (SHA-256 dedup). Set `DATAROOM_COMPLIANCE_LEVEL=off` to also skip Haiku compliance calls during bulk ingest; re-enable and `npm run compliance:audit` afterward.

**Castle events not appearing** — Castle integration is fail-quiet. Check that `CASTLE_API_URL`, `CASTLE_DEPLOYMENT_ID`, and `CASTLE_WEBHOOK_SECRET` are all set and that the Castle endpoint returns 2xx for `POST /deployments/{id}/events`. Events fire after successful ingest and after each answered chat turn.

**Tenant vars silently ignored** — Tenant branding only activates when `DATAROOM_TENANT_SLUG` is set or `TENANT_MODE=tenant`. Without it the app defaults to "Dataroom" branding and no Castle events fire (Castle vars may still be present; they are read independently).

---

## Web Brain — per-tenant backend URL

The Web Brain Chrome extension ships with `http://localhost:3000` as its default backend URL. For a deployed (non-local) tenant instance you need to point it at the correct URL **after installation**:

1. Load the extension unpacked from `extensions/web-brain/dist/`.
2. Click the extension icon → **Settings** tab.
3. Paste your Dataroom backend URL (e.g. `https://dataroom.acme.com`) into the **Backend URL** field and save.
4. Go to `<backend-url>/extension/connect`, enter the passcode (if set), copy the extension token.
5. Paste the token into the **Token** field in the extension Settings tab.

The extension will now capture pages and send them to your tenant's Dataroom instance. Captures land as `documents` rows tagged `source='web_brain'` and ride the same retrieval, citation, and compliance plumbing.

---

## First call checklist

- [ ] Env vars set in Vercel / Railway / your host (not committed to the repo)
- [ ] `APP_PASSCODE` rotated to a value only the tenant knows
- [ ] First document uploaded, status `ready`
- [ ] First question answered with at least one citation
- [ ] Compliance report reviewed: `npm run compliance:audit` → `data/compliance-report-*.md`
- [ ] If Castle integration: at least one `document_ingested` event visible in Castle dashboard
- [ ] Web Brain token pasted and first capture confirmed (optional)
