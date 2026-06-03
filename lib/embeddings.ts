import "./local-mode";
import { z } from "zod";
import {
  EMBEDDING_DIM,
  EMBEDDING_MODEL,
  LOCAL_MODE,
  LOCAL_EMBED_MODEL,
  LOCAL_EMBED_URL,
} from "./constants";
import { tenant } from "./tenant";

export const EMBED_DIM = EMBEDDING_DIM;

const OPENAI_EMBED_URL = "https://api.openai.com/v1/embeddings";

// OpenAI + LM Studio (OpenAI-compatible /v1/embeddings) share this shape.
const OpenAiShape = z.object({
  data: z.array(z.object({ embedding: z.array(z.number()) })),
});
// Ollama's native /api/embed shape.
const OllamaShape = z.object({
  embeddings: z.array(z.array(z.number())),
});

export async function embedBatch(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return [];
  const raw = LOCAL_MODE ? await embedLocal(texts) : await embedOpenAI(texts);
  // Normalize defensively: dot-product == cosine only for unit vectors. Ollama
  // returns L2-normalized vectors already; LM Studio / OpenAI may not, and
  // re-normalizing a unit vector is a no-op, so this is always safe.
  return raw.map((v) => normalize(new Float32Array(v)));
}

async function embedLocal(texts: string[]): Promise<number[][]> {
  const isOllamaNative = LOCAL_EMBED_URL.includes("/api/embed");
  const res = await fetch(LOCAL_EMBED_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: LOCAL_EMBED_MODEL, input: texts }),
  });
  if (!res.ok) {
    throw new Error(`local embed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const json = await res.json();
  const vectors = isOllamaNative
    ? OllamaShape.parse(json).embeddings
    : OpenAiShape.parse(json).data.map((d) => d.embedding);
  if (vectors[0] && vectors[0].length !== EMBED_DIM) {
    throw new Error(
      `local embed returned ${vectors[0].length}-dim vectors, expected ${EMBED_DIM}. ` +
        `Check LOCAL_EMBED_MODEL / EMBEDDING_DIM and re-ingest.`,
    );
  }
  return vectors;
}

async function embedOpenAI(texts: string[]): Promise<number[][]> {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  const res = await fetch(OPENAI_EMBED_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: texts,
      ...(tenant.slug ? { user: tenant.slug } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`embeddings ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return OpenAiShape.parse(await res.json()).data.map((d) => d.embedding);
}

export async function embedOne(text: string): Promise<Float32Array> {
  const [v] = await embedBatch([text]);
  return v;
}

export function normalize(v: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}
