import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "../db";
import { sha256OfString } from "../hash";

/**
 * Extension auth. A long-lived, revocable Bearer credential per install.
 * We store only sha256(token) — the raw token is shown once at mint time and
 * lives in the extension's chrome.storage.local thereafter. No user_id: the
 * dataroom is single-tenant (one APP_PASSCODE), so the token just proves the
 * caller is an authorized install.
 */

export type TokenRow = {
  id: number;
  token_hash: string;
  device_label: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export function mintToken(deviceLabel?: string): { token: string; id: number } {
  const raw = `wb_${randomBytes(32).toString("base64url")}`;
  const info = db
    .prepare(
      `INSERT INTO web_brain_tokens (token_hash, device_label, created_at)
       VALUES (?, ?, ?)`,
    )
    .run(sha256OfString(raw), deviceLabel ?? null, Date.now());
  return { token: raw, id: Number(info.lastInsertRowid) };
}

export function validateToken(raw: string | null | undefined): TokenRow | null {
  if (!raw) return null;
  const row = db
    .prepare(
      `SELECT * FROM web_brain_tokens WHERE token_hash = ? AND revoked_at IS NULL`,
    )
    .get(sha256OfString(raw)) as TokenRow | undefined;
  if (!row) return null;
  db.prepare(`UPDATE web_brain_tokens SET last_used_at = ? WHERE id = ?`).run(
    Date.now(),
    row.id,
  );
  return row;
}

export function revokeToken(id: number): void {
  db.prepare(`UPDATE web_brain_tokens SET revoked_at = ? WHERE id = ?`).run(
    Date.now(),
    id,
  );
}

export function bearerFrom(req: NextRequest): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/** Returns the validated token row, or null. Routes turn null into a 401. */
export function authExtension(req: NextRequest): TokenRow | null {
  return validateToken(bearerFrom(req));
}
