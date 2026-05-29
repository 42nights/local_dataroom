import "./load-env";
import fs from "node:fs/promises";
import path from "node:path";
import { ensureSchema } from "../lib/db/ensure";
import { db, PATHS } from "../lib/db/index";
import { answerQuestion } from "../lib/search";

// The 8-query smoke set, in the order test_queries.md recommends for first wiring.
const QUERIES: Array<{ id: string; q: string; kind: string; expect: string }> = [
  { id: "1", kind: "single-source", q: "What's the monthly cost of Linear after we renegotiated?", expect: "$1,200/mo (was $1,440)" },
  { id: "15", kind: "refusal", q: "What's the CEO of Helio Robotics' name?", expect: "REFUSAL — only CTO Jerry Xu is in the corpus" },
  { id: "3", kind: "single-source (JSON)", q: "What was the severity and duration of the March 15 Sentry incident?", expect: "P2, 28 minutes" },
  { id: "5", kind: "single-source (DOCX)", q: "What's step 4 of the vendor negotiation playbook?", expect: "Run the counter through approvals; >$1k/mo → #vendor-spend; CFO/CTO sign-off" },
  { id: "2", kind: "single-source (PDF)", q: "What's the termination notice period in the Helio MSA?", expect: "60 days written notice for convenience" },
  { id: "6", kind: "multi-source", q: "How much money did we save on Linear and what was the negotiation pattern?", expect: "$240/mo ($2,880/yr); 5-step counter pattern" },
  { id: "12", kind: "synthesis/numeric", q: "Of the vendors we've negotiated this quarter, which produced the biggest annualized saving?", expect: "Datadog (~$20,400/yr via not signing + Grafana)" },
  { id: "23", kind: "verbatim-quote", q: "Quote me the exact language from the MSA about the permissioned card's monthly ceiling.", expect: "Verbatim text from §4.2" },
];

function pct(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
  return s[idx];
}

async function main() {
  ensureSchema();
  const mode = process.env.LOCAL_MODE === "true" ? "local" : "cloud";
  const chunkCount = (db.prepare("SELECT COUNT(*) n FROM chunks").get() as { n: number }).n;
  const docCount = (db.prepare("SELECT COUNT(*) n FROM documents WHERE status='ready'").get() as { n: number }).n;

  // eslint-disable-next-line no-console
  console.log(`\n=== SMOKE TEST · mode=${mode} · ${docCount} docs · ${chunkCount} chunks ===\n`);

  const results: Array<Record<string, unknown>> = [];
  const latencies: number[] = [];

  for (const { id, q, kind, expect } of QUERIES) {
    const t0 = performance.now();
    let answerable = false;
    let answer = "";
    let citations = 0;
    let confidence = "";
    let citationSample = "";
    let error = "";
    try {
      const r = await answerQuestion(q);
      answerable = r.answerable;
      answer = r.answer;
      citations = r.citations.length;
      confidence = r.confidence;
      citationSample = r.citations[0]?.quote?.slice(0, 80) ?? "";
    } catch (e) {
      error = (e as Error).message;
    }
    const ms = Math.round(performance.now() - t0);
    latencies.push(ms);
    results.push({ id, kind, q, expect, answerable, confidence, citations, citationSample, answer, ms, error });

    // eslint-disable-next-line no-console
    console.log(
      `#${id} [${kind}] ${ms}ms\n  Q: ${q}\n  expect: ${expect}\n  answerable=${answerable} conf=${confidence} cites=${citations}${error ? ` ERROR=${error}` : ""}\n  A: ${answer.slice(0, 300).replace(/\n/g, " ")}\n`,
    );
  }

  const summary = {
    mode,
    docCount,
    chunkCount,
    p50_ms: pct(latencies, 50),
    p95_ms: pct(latencies, 95),
    median_ms: pct(latencies, 50),
    refusalCorrect: results.find((r) => r.id === "15")?.answerable === false,
    noCrashes: results.every((r) => !r.error),
  };
  // eslint-disable-next-line no-console
  console.log("SUMMARY", JSON.stringify(summary, null, 2));

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(PATHS.DATA_DIR, `smoke-${mode}-${stamp}.json`);
  await fs.writeFile(outPath, JSON.stringify({ summary, results }, null, 2), "utf8");
  // eslint-disable-next-line no-console
  console.log(`\nWrote ${outPath}`);
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
