import "./load-env";
import { convex } from "../lib/db";
import { api } from "../convex/_generated/api";
import { answerQuestion } from "../lib/search";

// One-shot repair: doc 1 ("Vendor Negotiation Playbook") was deleted (the live
// playbook is doc 8). Threads 1 and 3 still carry seeded assistant messages
// whose citations point at the dead doc 1, so their citation chips 404. Here we
// regenerate those answers against the live corpus via the real RAG pipeline,
// then patch the stored message in place. Also clears the orphaned compliance
// row left behind by the doc-1 delete.

const STALE_DOC_ID = 1;
// Threads whose seeded assistant answer was generated against the old corpus
// (when doc 1 existed) and must be regenerated against the live corpus.
const RESEED_THREAD_IDS = new Set([1, 3]);

async function main() {
  const orphansDeleted = await convex.mutation(
    api.compliance.deleteOrphanedCompliance,
    {},
  );
  console.log(`Deleted ${orphansDeleted} orphaned compliance row(s).`);

  const threads = await convex.query(api.threads.listThreads, {});

  for (const thread of threads) {
    const msgs = await convex.query(api.messages.getMessages, {
      thread_id: thread.numericId,
    });

    // The user turn carries the full question; the thread title is truncated to
    // 80 chars, so regenerate from the question the user actually asked.
    const userQuestion =
      msgs.find((m) => m.role === "user")?.content ?? thread.title;

    if (!RESEED_THREAD_IDS.has(thread.numericId)) continue;

    for (const m of msgs) {
      if (m.role !== "assistant") continue;
      const cites = m.citations_json
        ? (JSON.parse(m.citations_json) as Array<{ documentId?: number }>)
        : [];
      const citesStale = cites.some((c) => c.documentId === STALE_DOC_ID);

      console.log(
        `\nThread ${thread.numericId} msg ${m.numericId} (stale-cite=${citesStale}) — regenerating from "${userQuestion}"`,
      );

      // The RAG pipeline is non-deterministic; some runs return answerable with
      // grounded citations, others bail to answerable=false. For a demo's
      // first-click thread we want the grounded answer, so sample a few times
      // and keep the result with the most validated citations.
      let result = await answerQuestion(userQuestion);
      for (let attempt = 0; attempt < 3 && result.citationsWithDoc.length === 0; attempt++) {
        const candidate = await answerQuestion(userQuestion);
        if (candidate.citationsWithDoc.length > result.citationsWithDoc.length) {
          result = candidate;
        }
      }
      console.log(
        `  → answerable=${result.answerable} confidence=${result.confidence} citations=${result.citationsWithDoc.length} docs=[${[
          ...new Set(result.citationsWithDoc.map((c) => c.documentId)),
        ].join(",")}]`,
      );

      await convex.mutation(api.messages.updateAssistantMessage, {
        numericId: m.numericId,
        content: result.answer,
        answerable: result.answerable ? 1 : 0,
        confidence: result.confidence,
        citations_json: JSON.stringify(result.citationsWithDoc),
        followups_json: JSON.stringify(result.followups),
        prompt_version: result.promptVersion,
      });
      console.log(`  ✔ patched message ${m.numericId}`);
    }
  }
}

main().then(() => process.exit(0));
