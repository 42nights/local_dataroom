# Data Room — Local Port: Findings

**Date:** 2026-05-29
**Hardware:** MacBook Pro, Apple M4 Max (12P + 4E cores), 48 GB unified memory
**Runtime:** LM Studio (OpenAI-compatible server on `127.0.0.1:1234`)
**LLM tested:** `qwen/qwen3.5-9b` (loaded at 16K context, ~10.5 GB)
**Embeddings:** `nomic-embed-text v1.5` (768-dim, ~84 MB) — the spec's named fallback
**Mode:** `LOCAL_MODE=true` — zero network calls to OpenAI or Anthropic (enforced by a fetch guard)

> **Model-availability note.** The spec's *primary* picks — Gemma 4 E4B on LM Studio and `embeddinggemma` on Ollama — were not installed on this machine (Ollama isn't installed; no Gemma in LM Studio). The port is fully config-driven, so we ran the spec's named fallbacks instead: `qwen/qwen3.5-9b` for generation and `nomic-embed-text v1.5` (768-dim) for embeddings. Both are legitimate local substitutes; swapping to Gemma 4 + embeddinggemma is a one-line `.env.local` change once they're pulled.

---

## TL;DR

- **Did it work?** Yes. The architecture ports cleanly. 7 of 8 smoke queries returned correct, citation-grounded answers entirely on-device. The refusal path works deterministically. Zero cloud touches — verified by a runtime fetch guard that hard-fails on any non-localhost request.
- **Quality vs cloud:** Effectively **at parity on grounded retrieval** — local got 7/8 correct, cloud got 7/8 in the same captured run (each missed a different query). Local even nailed the multi-source stitch (#6) and the verbatim-quote check (#23). The one local failure (#12) is the hardest numeric-synthesis query.
- **Performance:** This is the real gap. **Local p50 ≈ 47 s, p95 ≈ 139 s** vs **cloud p50 ≈ 12 s, p95 ≈ 37 s** — roughly **4× slower**, driven almost entirely by qwen3.5's heavy hidden "reasoning" pass (1–4k reasoning tokens per answer, sometimes more).
- **Recommendation:** **Lean buy the Mac Studio — with one caveat to retest first.** Answer quality is already good enough on a 9B model; the blocker is latency, and latency is a hardware/model-choice problem, not an architecture problem. A Mac Studio with more memory bandwidth + a non-reasoning model (or the bigger MoE) should bring response times into the usable range. Retest with Gemma 4 / a non-reasoning model before committing — see Open Questions.

---

## What changed in the code

Two real call-site swaps plus a guard and two scripts — about 120 LOC, no schema or UI changes.

| File | Change |
|---|---|
| `lib/embeddings.ts` | OpenAI HTTPS → local endpoint. Dispatches on `LOCAL_MODE`; supports both Ollama `/api/embed` and LM Studio OpenAI-compat `/v1/embeddings`. Vectors normalized defensively (dot = cosine). |
| `lib/llm.ts` (new) | `callLLM()` dispatcher: Anthropic in cloud, local OpenAI-compat `/v1/chat/completions` in local. `search.ts` now calls this instead of `callAnthropic` directly. |
| `lib/local-mode.ts` (new) | Fetch monkey-patch that throws on any non-localhost request; refuses to start if a cloud key is set alongside `LOCAL_MODE`. Imported by the call sites, the app layout, and every script. |
| `lib/constants.ts` | `EMBEDDING_DIM` 1536→768 under local; retuned `RETRIEVAL`/`CHUNKER`/`MAX_RETRIES` per §3. |
| `scripts/ingest-fixtures.ts` (new) | Walks `test_fixtures/` (skips the query file) and ingests each doc. `npm run ingest:fixtures`. |
| `scripts/smoke-test.ts` (new) | Runs the 8-query smoke, captures answers + latency, writes a JSON artifact. `npm run smoke`. |
| `.env.local` | `LOCAL_MODE`, local URLs/models. Cloud keys moved to `.env.cloud.local` (restore with one `cp`). |

**Two things the spec's code sketch didn't anticipate, found by actually running it:**

1. **Forced native tool-calls return empty on this build.** LM Studio + qwen3.5 with `tool_choice` produced no `tool_calls` and no content — the model spent the whole turn in its hidden reasoning channel. Fix: drop native function-calling, instruct a bare JSON object, parse it out of `message.content`. The verbatim-citation validator is unchanged and still the safety net.
2. **The reasoning model needs a big token budget.** qwen reasons 1–4k tokens *before* emitting the JSON. With a small `max_tokens` the answer truncates. Set `max_tokens: 6000` and a 16K context window (the default 4096 overflowed our retrieval prompts outright).

---

## The 8-query smoke test (side-by-side)

Cloud = Claude Opus + `text-embedding-3-small` (1536d). Local = qwen3.5-9b + nomic-embed (768d). Same corpus (9 Helio fixtures), same retrieval/validation code. Raw artifacts: `dataroom/data/smoke-cloud-*.json`, `dataroom/data/smoke-local-*.json`.

| # | Query | Expected | Cloud | Local | Refusal OK | Cites valid | Grade |
|---|---|---|---|---|:--:|:--:|:--:|
| 1 | Linear cost after renegotiation | $1,200/mo | ✓ $1,200 (2 cites, 37 s) | ✓ $1,200 (2 cites, 54 s) | n/a | ✓ | **A** |
| 15 | Helio CEO's name | refuse (only CTO known) | ✓ refused | ✓ refused (names CTO Jerry Xu) | ✓ | n/a | **A** |
| 3 | Sentry incident severity/duration | P2, 28 min | ✓ (5 cites, 7 s) | ✓ P2/28 min (1 cite, 14 s) | n/a | ✓ | **A** |
| 5 | Playbook step 4 | approvals → #vendor-spend, CFO/CTO | ✓ (2 cites, 16 s) | ✓ (2 cites, 47 s) | n/a | ✓ | **A** |
| 2 | MSA termination notice | 60 days for convenience | ✓ (3 cites, 7 s) | ✓ 60 days + cure terms (2 cites, 52 s) | n/a | ✓ | **A** |
| 6 | Linear savings + pattern (multi-source) | $2,880/yr + 5-step | ⚠︎ glitch¹ | ✓ $2,880/yr + 5-step (2 cites, 35 s) | n/a | ✓ | **A (local)** |
| 12 | Biggest annualized saving (synthesis) | Datadog ~$20,400/yr | ✓ Datadog (medium conf, 12 s) | ✗ truncated² (139 s) | n/a | — | **fail (local)** |
| 23 | Verbatim MSA card-ceiling quote | §4.2 verbatim | ✓ (2 cites, 5 s) | ✓ exact "$5,000" quote (1 cite, 41 s) | n/a | ✓ | **A** |

¹ In the captured cloud run, #6 returned `answerable:false` because Claude double-wrapped its tool output as a JSON string (a structured-output hiccup) — retrieval was correct. Local handled #6 cleanly.
² qwen reasoned past the 6000-token budget on the hardest query and truncated its JSON; the result degraded gracefully to `answerable:false` (no crash, validator didn't throw).

**Score: local 7/8 correct, cloud 7/8 correct** — parity on grounded retrieval, different failure modes.

---

## Failure modes observed

- **Latency, not accuracy, is the wall.** Every local answer carries a 1–4k-token hidden reasoning pass. Median answer ~47 s; the hardest query hit 139 s. Cloud answers the same set in 5–37 s. For an interactive data room this is the difference between "usable" and "go get coffee."
- **Hardest multi-doc numeric synthesis (#12) fails.** The reasoning balloons past any practical token budget and the JSON truncates. The model *can* reason about it; it just can't finish within a sane response window on a 9B.
- **Native tool-calling is unreliable on this LM Studio/qwen build** (empty tool_calls). We route around it with JSON-in-content; a model with solid OpenAI-compat function-calling (the spec claims Gemma 4 fixes this) would let us restore the cleaner tool path.
- **Memory eviction under pressure.** When a second large model was loaded, LM Studio evicted the embedding model mid-run and a query failed with "Operation canceled." Fixed by pinning the embedder with a long TTL. On a 48 GB machine, running a 10 GB LLM + a 22 GB MoE + the embedder at once is over budget.
- **No confident hallucinations observed.** Refusal (#15) was clean, and the verbatim-quote validator (#23) held. The safety posture the cloud version relies on survives the port intact.

## What a bigger model would likely fix (not yet tested)

`qwen/qwen3.5-35b-a3b` (a 22 GB MoE, analogous to the spec's Gemma 4 26B A4B) is installed but untested here — it was unloaded to free memory for a clean 9B run. It's the obvious next step for #12 and is the kind of model a Mac Studio's larger memory makes comfortable.

## Hardware constraints

- **Memory used:** qwen3.5-9b @ 16K context = **10.45 GB**; nomic embedder = **84 MB**. Comfortable on 48 GB; system stayed ~63% free with the 9B + embedder loaded.
- **Latency:** p50 ≈ **47 s**, p95 ≈ **139 s** per query (reasoning-dominated). Embedding calls are sub-second.
- **Model warm-up:** ~1.3 s to load qwen3.5-9b from cache (already-downloaded weights).
- **Concurrency:** single-user only here; LM Studio serializes. Not stress-tested for parallel queries.

## Open questions for Ayaan

1. **Retest with a non-reasoning model before buying.** qwen3.5's reasoning pass is most of the latency. Gemma 4 E4B (the spec's primary) or any non-reasoning 4–9B should answer in single-digit seconds at this quality. This is the single highest-value follow-up — it likely turns "4× slower" into "comparable."
2. **Is 7/8 grounded-correct at ~10–50 s "buy" territory, or do you need cloud-speed?** The quality is there today; the question is purely whether the latency is acceptable for how the team will use it.
3. **The bigger MoE (qwen-35b-a3b / Gemma 4 26B A4B) for the hard-synthesis tail** — worth testing on the Mac Studio's memory headroom to close #12.
4. **Single-user vs concurrent.** If multiple people query at once, LM Studio queues; the Mac Studio sizing should account for that.

---

## Recommendation

**Buy the Mac Studio — but spend an afternoon first retesting with a non-reasoning model (Gemma 4 E4B) to confirm the latency drops.** The architecture port is done and clean, answer quality on a small local model already matches cloud on grounded retrieval (7/8, citations intact, refusals intact), and zero-cloud-touch is enforced at the network layer. The only real gap is speed, and speed is a model-and-hardware choice — exactly what the Mac Studio plus a non-reasoning model is positioned to fix. If a quick Gemma 4 retest brings p50 under ~10 s at this quality, it's a clear buy.
