// Lazy-loaded local compressor using @mlc-ai/web-llm.
// Only imported/executed when mode === "local" and WebGPU is available.
// @mlc-ai/web-llm is an optional peer dependency — loaded at runtime via CDN
// or a local install. If unavailable the compressor falls back to cloud mode.

export class WebGPUUnavailableError extends Error {
  constructor() {
    super(
      "WebGPU is not available in this browser. Switch to Cloud mode in Settings."
    );
    this.name = "WebGPUUnavailableError";
  }
}

export class LocalCompressorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalCompressorError";
  }
}

// We type the engine loosely to avoid a hard compile dependency on the package.
// At runtime this is the MLCEngine from @mlc-ai/web-llm.
interface WebLLMEngine {
  chat: {
    completions: {
      create(params: {
        messages: Array<{ role: string; content: string }>;
        temperature: number;
        max_tokens: number;
      }): Promise<{
        choices: Array<{ message: { content: string | null } }>;
      }>;
    };
  };
}

interface WebLLMModule {
  CreateMLCEngine(
    model: string,
    options: {
      initProgressCallback?: (p: { text: string }) => void;
    }
  ): Promise<WebLLMEngine>;
}

let enginePromise: Promise<WebLLMEngine> | null = null;

async function getEngine(): Promise<WebLLMEngine> {
  // Guard: check WebGPU availability
  if (!("gpu" in navigator)) throw new WebGPUUnavailableError();

  if (!enginePromise) {
    // Runtime import — the package must be installed for local mode to work.
    // We use a string-computed import path so Rollup does not statically bundle it.
    const pkgName = "@mlc-ai/web-llm";
    const mod = await import(/* @vite-ignore */ pkgName).catch((err: unknown) => {
      throw new LocalCompressorError(
        `Failed to load web-llm (install @mlc-ai/web-llm to use Local mode): ${(err as Error).message}`
      );
    }) as WebLLMModule;

    enginePromise = mod.CreateMLCEngine("Llama-3.2-1B-Instruct-q4f32_1-MLC", {
      initProgressCallback: (progress) => {
        console.debug("[WebBrain/webllm]", progress.text);
      },
    });
  }

  return enginePromise;
}

/** Produce a dense summary of `text` using the local LLM. */
export async function compress(text: string): Promise<string> {
  const engine = await getEngine();

  const SYSTEM =
    "You are a precise summarizer. Given a web page's extracted text, produce a dense, factual summary in 3-5 sentences. Include key facts, entities, and concepts. Output ONLY the summary — no preamble, no explanation.";

  const MAX_CHARS = 6000;
  const truncated =
    text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + "…" : text;

  const reply = await engine.chat.completions.create({
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: truncated },
    ],
    temperature: 0.2,
    max_tokens: 256,
  });

  const content = reply.choices[0]?.message?.content;
  if (!content) throw new LocalCompressorError("Empty response from local model");
  return content.trim();
}

/** Returns true if the local model engine is already loaded and ready. */
export function isEngineReady(): boolean {
  return enginePromise !== null;
}

/** Resets the engine (e.g., on mode toggle). */
export function resetEngine(): void {
  enginePromise = null;
}
