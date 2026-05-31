import { callStructured } from "./structured";
import {
  COMPRESS_TOOL,
  CompressSchema,
  compressPrompt,
  type CompressResult,
} from "./prompts";

/**
 * Compress a single capture's readable text into a dense memory + topic tags.
 * Used in CLOUD mode only — in LOCAL mode the extension's in-browser WebLLM
 * has already compressed the text before it reaches the backend, so the route
 * skips this call and stores the extension's `compressed` payload directly.
 *
 * On any LLM failure we fall back to a truncated raw excerpt rather than losing
 * the capture — a degraded memory beats a dropped one.
 */
export async function compressCapture(args: {
  url: string;
  title: string;
  text: string;
  highlights?: string[];
  note?: string;
}): Promise<CompressResult> {
  const { system, user } = compressPrompt(args);
  try {
    const { data } = await callStructured({
      system,
      user,
      tool: COMPRESS_TOOL,
      schema: CompressSchema,
      maxTokens: 1200,
    });
    if (data && data.dense_summary.trim()) return data;
  } catch {
    /* fall through to the excerpt fallback */
  }
  return { dense_summary: args.text.slice(0, 2000), topics: [] };
}
