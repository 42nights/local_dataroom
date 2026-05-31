PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_hash TEXT NOT NULL UNIQUE,
  storage_path TEXT NOT NULL,
  status TEXT NOT NULL,
  parser_used TEXT,
  prompt_version TEXT,
  parsed_markdown_preview TEXT,
  chunk_count INTEGER,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  token_count INTEGER,
  embedding BLOB,
  UNIQUE(document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);

CREATE TABLE IF NOT EXISTS threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL,
  answerable INTEGER,
  confidence TEXT,
  citations_json TEXT,
  followups_json TEXT,
  prompt_version TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_json TEXT,
  ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts);

-- Compliance addendum (v0.2) -------------------------------------------------

CREATE TABLE IF NOT EXISTS document_compliance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  labels_json TEXT NOT NULL,            -- JSON array: ["phi","pii"]
  highest_severity TEXT NOT NULL,       -- 'block' | 'warn' | 'clean'
  findings_json TEXT NOT NULL,          -- detailed per-finding records
  regex_pass_version TEXT NOT NULL,
  llm_pass_version TEXT,                 -- null if LLM pass was skipped
  llm_pass_model TEXT,
  scanned_at INTEGER NOT NULL,
  UNIQUE(document_id, regex_pass_version, llm_pass_version)
);

CREATE INDEX IF NOT EXISTS idx_dc_doc ON document_compliance(document_id);
CREATE INDEX IF NOT EXISTS idx_dc_sev ON document_compliance(highest_severity);

-- LLM-pass result cache, keyed by content so an unchanged doc never re-pays
-- for the semantic pass (even across documents that share identical content).
CREATE TABLE IF NOT EXISTS compliance_llm_cache (
  content_hash TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  model TEXT NOT NULL,
  findings_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (content_hash, prompt_version, model)
);

-- chunks.compliance_labels_json / compliance_severity are added by migrate.ts
-- via ALTER TABLE (SQLite has no idempotent ADD COLUMN inside this file).

-- Web Brain (v0.3) -----------------------------------------------------------
-- The browser extension's captures become `documents` rows tagged
-- source='web_brain' (chunks always need a parent document, so the capture is
-- the document and its readable text is chunked underneath it). The web_brain
-- columns on `documents` are added idempotently by migrate.ts. These two tables
-- are new.

-- One row per tier consolidation (a daily/weekly/monthly memory rollup). The
-- rollup's compressed summary is ALSO stored as a documents row (tier=<tier>);
-- parent_document_id points at it. topics_json is the structured summary.
CREATE TABLE IF NOT EXISTS web_brain_consolidations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tier TEXT NOT NULL,                       -- 'daily' | 'weekly' | 'monthly'
  window_start INTEGER NOT NULL,            -- inclusive, ms epoch
  window_end INTEGER NOT NULL,              -- exclusive, ms epoch
  source_count INTEGER NOT NULL,            -- captures folded in
  topics_json TEXT NOT NULL,                -- [{summary, supporting_captures, optional_conclusion}]
  parent_document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE(tier, window_start, window_end)
);

CREATE INDEX IF NOT EXISTS idx_wbc_tier_window
  ON web_brain_consolidations(tier, window_start);

-- Extension auth: a long-lived, revocable Bearer credential per install. We
-- store only the sha256 hash; the raw token is shown once at mint time and
-- lives in chrome.storage.local thereafter. No user_id — the dataroom is
-- single-tenant (one passcode), so every install shares one logical owner.
CREATE TABLE IF NOT EXISTS web_brain_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,          -- sha256(raw token)
  device_label TEXT,                         -- "Chrome on MacBook Pro"
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_wbt_hash ON web_brain_tokens(token_hash);
