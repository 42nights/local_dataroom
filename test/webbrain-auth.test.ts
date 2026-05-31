import { describe, it, expect, beforeAll } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import type { NextRequest } from "next/server";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "webbrain-auth-"));
process.chdir(tmp);

let db: typeof import("../lib/db/index").db;
let ensureSchema: typeof import("../lib/db/ensure").ensureSchema;
let mintToken: typeof import("../lib/auth/extension").mintToken;
let validateToken: typeof import("../lib/auth/extension").validateToken;
let revokeToken: typeof import("../lib/auth/extension").revokeToken;
let bearerFrom: typeof import("../lib/auth/extension").bearerFrom;

function reqWithAuth(header: string | null): NextRequest {
  return {
    headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? header : null) },
  } as unknown as NextRequest;
}

beforeAll(async () => {
  ({ db } = await import("../lib/db/index"));
  ({ ensureSchema } = await import("../lib/db/ensure"));
  ({ mintToken, validateToken, revokeToken, bearerFrom } = await import(
    "../lib/auth/extension"
  ));
  ensureSchema();
});

describe("extension auth", () => {
  it("mints a wb_ token and validates it", () => {
    const { token, id } = mintToken("Chrome on Test");
    expect(token.startsWith("wb_")).toBe(true);
    const row = validateToken(token);
    expect(row?.id).toBe(id);
    expect(row?.device_label).toBe("Chrome on Test");
  });

  it("rejects an unknown token", () => {
    expect(validateToken("wb_not-a-real-token")).toBeNull();
    expect(validateToken(null)).toBeNull();
    expect(validateToken("")).toBeNull();
  });

  it("rejects a revoked token", () => {
    const { token, id } = mintToken();
    expect(validateToken(token)).not.toBeNull();
    revokeToken(id);
    expect(validateToken(token)).toBeNull();
  });

  it("stores only the hash, never the raw token", () => {
    const { token } = mintToken();
    const rows = db
      .prepare(`SELECT token_hash FROM web_brain_tokens`)
      .all() as Array<{ token_hash: string }>;
    expect(rows.every((r) => r.token_hash !== token)).toBe(true);
  });

  it("parses the Bearer header", () => {
    expect(bearerFrom(reqWithAuth("Bearer abc123"))).toBe("abc123");
    expect(bearerFrom(reqWithAuth("bearer xyz"))).toBe("xyz");
    expect(bearerFrom(reqWithAuth(null))).toBeNull();
    expect(bearerFrom(reqWithAuth("Basic abc"))).toBeNull();
  });
});
