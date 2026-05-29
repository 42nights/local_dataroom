import { LOCAL_MODE } from "./constants";

// Enforces Ayaan's "zero cloud touch" rule when LOCAL_MODE=true:
//   1. Refuse to start if a cloud API key is also present in the env — that
//      would mean a misconfiguration where code *could* reach OpenAI/Anthropic.
//   2. Monkey-patch global fetch to throw on any non-localhost request, so even
//      a stray call (telemetry, an SDK, a forgotten import) fails loudly
//      instead of silently leaving the machine.
//
// Side-effecting on import. Imported by the LLM/embedding call sites, the app
// layout, and every standalone script so the guard is installed before any
// outbound request can happen. Idempotent.

declare global {
  // eslint-disable-next-line no-var
  var __dataroom_local_guard: boolean | undefined;
}

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function hostOf(input: RequestInfo | URL): string | null {
  try {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export function enforceLocalMode() {
  if (!LOCAL_MODE) return;
  if (globalThis.__dataroom_local_guard) return;

  if (process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      "LOCAL_MODE=true but a cloud API key (OPENAI_API_KEY / ANTHROPIC_API_KEY) " +
        "is set. Remove cloud keys from the environment to guarantee zero cloud touch.",
    );
  }

  const origFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const host = hostOf(input);
    if (host !== null && !ALLOWED_HOSTS.has(host)) {
      throw new Error(`LOCAL_MODE: blocked outbound fetch to ${host}`);
    }
    return origFetch(input, init);
  }) as typeof fetch;

  globalThis.__dataroom_local_guard = true;
}

enforceLocalMode();
