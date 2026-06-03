import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Auto-incrementing sequence counters so external integer IDs remain stable.
  sequences: defineTable({
    name: v.string(), // e.g. "documents", "threads", "messages"
    next: v.number(),
  }).index("by_name", ["name"]),

  documents: defineTable({
    numericId: v.number(), // stable integer ID exposed to the app
    title: v.string(),
    original_filename: v.string(),
    mime: v.string(),
    size_bytes: v.number(),
    content_hash: v.string(),
    storage_path: v.string(), // Convex storageId or URL for web-brain captures
    status: v.string(), // 'parsing' | 'embedding' | 'ready' | 'error'
    parser_used: v.optional(v.string()),
    prompt_version: v.optional(v.string()),
    parsed_markdown_preview: v.optional(v.string()),
    chunk_count: v.optional(v.number()),
    error_message: v.optional(v.string()),
    // Web Brain extension columns
    source: v.optional(v.string()), // 'web_brain' | null (upload)
    source_url: v.optional(v.string()),
    captured_at: v.optional(v.number()),
    tier: v.optional(v.string()), // 'realtime' | 'daily' | 'weekly' | 'monthly'
    consolidated_into: v.optional(v.number()), // numericId of summary document
    highlights_json: v.optional(v.string()),
    note: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_numeric_id", ["numericId"])
    .index("by_content_hash", ["content_hash"])
    .index("by_status", ["status"])
    .index("by_source", ["source"])
    .index("by_created_at", ["created_at"]),

  chunks: defineTable({
    numericId: v.number(),
    document_id: v.number(), // numericId of parent document
    chunk_index: v.number(),
    text: v.string(),
    token_count: v.optional(v.number()),
    embedding: v.array(v.float64()),
    compliance_labels_json: v.optional(v.string()),
    compliance_severity: v.optional(v.string()),
  })
    .index("by_document", ["document_id"])
    .index("by_document_chunk", ["document_id", "chunk_index"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: 1536,
      filterFields: [],
    }),

  threads: defineTable({
    numericId: v.number(),
    title: v.string(),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_numeric_id", ["numericId"])
    .index("by_updated_at", ["updated_at"]),

  messages: defineTable({
    numericId: v.number(),
    thread_id: v.number(), // numericId of thread
    role: v.string(), // 'user' | 'assistant' | 'system'
    content: v.string(),
    status: v.string(), // 'pending' | 'streaming' | 'complete' | 'error'
    answerable: v.optional(v.number()), // 1 | 0 | null
    confidence: v.optional(v.string()),
    citations_json: v.optional(v.string()),
    followups_json: v.optional(v.string()),
    prompt_version: v.optional(v.string()),
    error_message: v.optional(v.string()),
    created_at: v.number(),
  })
    .index("by_numeric_id", ["numericId"])
    .index("by_thread", ["thread_id", "created_at"]),

  audit_log: defineTable({
    numericId: v.number(),
    action: v.string(),
    target_type: v.string(),
    target_id: v.string(),
    metadata_json: v.optional(v.string()),
    ts: v.number(),
  }).index("by_ts", ["ts"]),

  document_compliance: defineTable({
    document_id: v.number(), // numericId
    labels_json: v.string(),
    highest_severity: v.string(),
    findings_json: v.string(),
    regex_pass_version: v.string(),
    llm_pass_version: v.optional(v.string()),
    llm_pass_model: v.optional(v.string()),
    scanned_at: v.number(),
  })
    .index("by_document", ["document_id"])
    .index("by_severity", ["highest_severity"]),

  compliance_llm_cache: defineTable({
    content_hash: v.string(),
    prompt_version: v.string(),
    model: v.string(),
    findings_json: v.string(),
    created_at: v.number(),
  }).index("by_key", ["content_hash", "prompt_version", "model"]),

  web_brain_consolidations: defineTable({
    numericId: v.number(),
    tier: v.string(),
    window_start: v.number(),
    window_end: v.number(),
    source_count: v.number(),
    topics_json: v.string(),
    parent_document_id: v.optional(v.number()), // numericId
    created_at: v.number(),
  })
    .index("by_tier_window", ["tier", "window_start"])
    .index("by_window_key", ["tier", "window_start", "window_end"]),

  web_brain_tokens: defineTable({
    numericId: v.number(),
    token_hash: v.string(),
    device_label: v.optional(v.string()),
    created_at: v.number(),
    last_used_at: v.optional(v.number()),
    revoked_at: v.optional(v.number()),
  }).index("by_token_hash", ["token_hash"]),
});
