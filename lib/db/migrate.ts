import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./index";

function here(): string {
  if (typeof __dirname === "string") return __dirname;
  // ESM fallback
  return path.dirname(fileURLToPath((import.meta as { url: string }).url));
}

const SCHEMA_PATH = path.join(here(), "schema.sql");

function addColumnIfMissing(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

export function runMigrations() {
  const sql = fs.readFileSync(SCHEMA_PATH, "utf8");
  db.exec(sql);

  // Compliance addendum: chunk-level labels inherited from / specialized
  // beyond their parent doc. Done here (not in schema.sql) so re-running is
  // idempotent against an existing chunks table.
  addColumnIfMissing("chunks", "compliance_labels_json", "TEXT");
  addColumnIfMissing("chunks", "compliance_severity", "TEXT");

  // Web Brain (v0.3): a capture / tier-summary IS a documents row. These
  // columns tag it. Additive on the existing documents table, so they go here
  // (ALTER) rather than in schema.sql. NULL source is treated as 'upload'.
  addColumnIfMissing("documents", "source", "TEXT");
  addColumnIfMissing("documents", "source_url", "TEXT");
  addColumnIfMissing("documents", "captured_at", "INTEGER");
  addColumnIfMissing("documents", "tier", "TEXT");
  // Self-reference: a realtime capture folded into a daily summary points at
  // the summary's documents row. Searchable but ranked lower once consolidated.
  // SQLite can't ADD a CONSTRAINT, but ADD COLUMN with a REFERENCES clause IS
  // allowed when the column defaults to NULL — so this is a real FK (ON DELETE
  // SET NULL: deleting a summary un-folds its sources rather than dangling).
  addColumnIfMissing(
    "documents",
    "consolidated_into",
    "INTEGER REFERENCES documents(id) ON DELETE SET NULL",
  );
  addColumnIfMissing("documents", "highlights_json", "TEXT");
  addColumnIfMissing("documents", "note", "TEXT");

  // Indexes for source-scoped + tier-aware retrieval. CREATE INDEX IF NOT
  // EXISTS is idempotent even though the columns were just ALTERed in.
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_documents_source ON documents(source);
     CREATE INDEX IF NOT EXISTS idx_documents_tier_captured ON documents(tier, captured_at);`,
  );
}
