// Local mode: when LOCAL_MODE=true the whole stack runs against on-device
// models (LM Studio / Ollama) and never touches OpenAI or Anthropic. See
// lib/local-mode.ts for the hard network guard and build_spec_dataroom_local_port.md.
// DATAROOM_MODE="local" is a non-breaking alias for LOCAL_MODE=true.
export const LOCAL_MODE =
  process.env.LOCAL_MODE === "true" || process.env.DATAROOM_MODE === "local";

// Compliance level: controls whether the (more expensive) LLM semantic pass
// runs at ingest time. "standard" = regex + LLM (existing default). "strict" =
// same as standard for now (hook for a future secondary LLM pass). "off" =
// regex-only, no Haiku calls during ingest.
export type ComplianceLevel = "standard" | "strict" | "off";
export const DATAROOM_COMPLIANCE_LEVEL: ComplianceLevel = (() => {
  const v = process.env.DATAROOM_COMPLIANCE_LEVEL;
  if (v === "strict" || v === "off") return v;
  return "standard";
})();

// --- Embeddings -------------------------------------------------------------
// Cloud: OpenAI text-embedding-3-small (1536d). Local: a 768d model served by
// Ollama/LM Studio. Dimensions can't be mixed — switching modes requires a
// wipe + re-ingest (npm run ingest:fixtures).
export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIM = LOCAL_MODE ? 768 : 1536;

export const LOCAL_EMBED_URL =
  process.env.LOCAL_EMBED_URL ?? "http://127.0.0.1:11434/api/embed";
export const LOCAL_EMBED_MODEL =
  process.env.LOCAL_EMBED_MODEL ?? "embeddinggemma";

// --- Generation -------------------------------------------------------------
export const GENERATION_MODEL = "claude-opus-4-7";

export const LOCAL_LLM_URL =
  process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:1234/v1";
export const LOCAL_LLM_MODEL =
  process.env.LOCAL_LLM_MODEL ?? "google/gemma-4-e4b-it";

// Compliance: cheap/fast model for the semantic detection pass, and the
// stronger model for the adversarial pass in the audit script. (Cloud only —
// under LOCAL_MODE there is no Anthropic key, so the semantic pass is skipped
// and compliance runs regex-only.)
export const COMPLIANCE_MODEL = "claude-haiku-4-5";
export const COMPLIANCE_ADVERSARIAL_MODEL = "claude-opus-4-7";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

// Retrieval + chunking. The local model is smaller and the local embedder is
// weaker, so we widen retrieval, lower the score bar, shrink chunks, and add
// overlap. Tuned per build_spec_dataroom_local_port.md §3.
export const RETRIEVAL = {
  limit: LOCAL_MODE ? 12 : 8,
  chunkContextBefore: 1,
  chunkContextAfter: 1,
  topScoreMin: LOCAL_MODE ? 0.25 : 0.3,
  anyResultMin: 1,
} as const;

export const CHUNKER = {
  minChars: 200,
  maxChars: LOCAL_MODE ? 800 : 1200,
  overlapChars: LOCAL_MODE ? 150 : 100,
  hardMax: 4000,
} as const;

// Tool-use failures are more common on small local models, so allow one extra
// grounding retry there.
export const MAX_RETRIES = LOCAL_MODE ? 2 : 1;
