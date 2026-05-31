import { describe, it, expect, beforeAll, vi } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

// Temp DB (must chdir before lib/db is imported — see vector.test.ts).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "webbrain-search-"));
process.chdir(tmp);

// The query always embeds to the same fixed unit vector, so cosine to every
// seeded chunk (which we give the SAME vector) is identical — leaving the
// tier/consolidated/recency boosts as the ONLY thing that orders results.
vi.mock("../lib/embeddings", async (orig) => {
  const actual = await orig<typeof import("../lib/embeddings")>();
  const q = new Float32Array(1536);
  q[0] = 1;
  return { ...actual, embedOne: vi.fn(async () => actual.normalize(q)) };
});

let db: typeof import("../lib/db/index").db;
let ensureSchema: typeof import("../lib/db/ensure").ensureSchema;
let insertChunk: typeof import("../lib/vector").insertChunk;
let normalize: typeof import("../lib/embeddings").normalize;
let searchWebBrain: typeof import("../lib/webbrain/search").searchWebBrain;

function alignedVec(): Float32Array {
  const v = new Float32Array(1536);
  v[0] = 1; // identical direction to the query → cosine 1.0 before boosts
  return normalize(v);
}

const NOW = 1_900_000_000_000; // fixed "recent" epoch the seeds cluster around

function seedDoc(args: {
  id: number;
  source: string;
  tier: string | null;
  capturedAt: number;
  consolidatedInto?: number | null;
}) {
  db.prepare(
    `INSERT INTO documents
       (id, title, original_filename, mime, size_bytes, content_hash, storage_path,
        status, source, source_url, captured_at, tier, consolidated_into,
        created_at, updated_at)
     VALUES (?, ?, ?, 'text/web-capture', 10, ?, ?, 'ready', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    args.id,
    `Doc ${args.id}`,
    `https://ex.com/${args.id}`,
    `hash-${args.id}`,
    `https://ex.com/${args.id}`,
    args.source,
    `https://ex.com/${args.id}`,
    args.capturedAt,
    args.tier,
    args.consolidatedInto ?? null,
    args.capturedAt,
    args.capturedAt,
  );
  insertChunk({
    documentId: args.id,
    chunkIndex: 0,
    text: `content for doc ${args.id}`,
    embedding: alignedVec(),
  });
}

beforeAll(async () => {
  ({ db } = await import("../lib/db/index"));
  ({ ensureSchema } = await import("../lib/db/ensure"));
  ({ insertChunk } = await import("../lib/vector"));
  ({ normalize } = await import("../lib/embeddings"));
  ({ searchWebBrain } = await import("../lib/webbrain/search"));

  ensureSchema();
  db.exec(`DELETE FROM chunks; DELETE FROM documents;`);

  seedDoc({ id: 1, source: "web_brain", tier: "realtime", capturedAt: NOW });
  seedDoc({ id: 2, source: "web_brain", tier: "monthly", capturedAt: NOW });
  seedDoc({
    id: 3,
    source: "web_brain",
    tier: "realtime",
    capturedAt: NOW,
    consolidatedInto: 2,
  });
  // An uploaded file with the SAME vector — must never appear in web_brain search.
  seedDoc({ id: 4, source: "upload", tier: null, capturedAt: NOW });
});

describe("searchWebBrain", () => {
  it("returns only web_brain documents (never uploads)", async () => {
    const hits = await searchWebBrain("anything", { limit: 10 });
    const ids = hits.map((h) => h.documentId);
    expect(ids).not.toContain(4);
    expect(ids.length).toBeGreaterThan(0);
  });

  it("boosts a denser tier (monthly) above a realtime capture at equal cosine", async () => {
    const hits = await searchWebBrain("anything", { limit: 10 });
    const monthly = hits.findIndex((h) => h.documentId === 2);
    const realtime = hits.findIndex((h) => h.documentId === 1);
    expect(monthly).toBeGreaterThanOrEqual(0);
    expect(realtime).toBeGreaterThanOrEqual(0);
    expect(monthly).toBeLessThan(realtime); // monthly ranks higher
  });

  it("ranks a consolidated capture below its un-consolidated sibling", async () => {
    const hits = await searchWebBrain("anything", { limit: 10 });
    const fresh = hits.findIndex((h) => h.documentId === 1);
    const consolidated = hits.findIndex((h) => h.documentId === 3);
    expect(fresh).toBeLessThan(consolidated);
  });

  it("returns tier + url + capturedAt on each hit", async () => {
    const hits = await searchWebBrain("anything", { limit: 1 });
    expect(hits[0].url).toMatch(/^https:\/\/ex\.com\//);
    expect(typeof hits[0].capturedAt).toBe("number");
    expect(["realtime", "daily", "weekly", "monthly"]).toContain(hits[0].tier);
  });
});
