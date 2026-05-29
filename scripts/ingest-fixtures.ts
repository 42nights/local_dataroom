import "./load-env";
import fs from "node:fs/promises";
import path from "node:path";
import { ensureSchema } from "../lib/db/ensure";
import { ingestFile } from "../lib/ingest";
import { LOCAL_MODE, EMBEDDING_DIM } from "../lib/constants";

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".json": "application/json",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".txt": "text/plain",
};

// test_queries.md is the smoke-test query list, not corpus content — skip it so
// the model can't retrieve the expected answers.
const SKIP = new Set(["test_queries.md"]);

async function main() {
  ensureSchema();

  const dir =
    process.argv[2] ?? path.resolve(process.cwd(), "..", "test_fixtures");
  const entries = (await fs.readdir(dir)).filter(
    (f) => !SKIP.has(f) && MIME_BY_EXT[path.extname(f).toLowerCase()],
  );

  // eslint-disable-next-line no-console
  console.log(
    `Ingesting ${entries.length} fixtures from ${dir}\n` +
      `mode=${LOCAL_MODE ? "local" : "cloud"} · embedding dim=${EMBEDDING_DIM}\n`,
  );

  let ok = 0;
  for (const file of entries.sort()) {
    const full = path.join(dir, file);
    const bytes = await fs.readFile(full);
    const mime = MIME_BY_EXT[path.extname(file).toLowerCase()];
    try {
      const r = await ingestFile({ bytes, originalFilename: file, mime });
      // eslint-disable-next-line no-console
      console.log(
        `  ${r.ok ? "✓" : "✗"} ${file}` +
          (r.ok
            ? ` → doc ${r.documentId}${r.deduped ? " (deduped)" : ""}`
            : ` → ${r.error}`),
      );
      if (r.ok) ok++;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(`  ✗ ${file} → ${(e as Error).message}`);
    }
  }

  // eslint-disable-next-line no-console
  console.log(`\nDone. ${ok}/${entries.length} ingested.`);
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
