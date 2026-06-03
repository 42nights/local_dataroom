import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { convex } from "../db";
import { sha256OfString } from "../hash";
import { api } from "../../convex/_generated/api";

export type TokenRow = {
  id: number;
  token_hash: string;
  device_label: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export async function mintToken(deviceLabel?: string): Promise<{ token: string; id: number }> {
  const raw = `wb_${randomBytes(32).toString("base64url")}`;
  const id = await convex.mutation(api.webbrain.insertToken, {
    token_hash: sha256OfString(raw),
    device_label: deviceLabel,
    created_at: Date.now(),
  });
  return { token: raw, id };
}

export async function validateToken(raw: string | null | undefined): Promise<TokenRow | null> {
  if (!raw) return null;
  const row = await convex.query(api.webbrain.getTokenByHash, {
    token_hash: sha256OfString(raw),
  });
  if (!row || row.revoked_at != null) return null;
  // Update last_used_at (fire-and-forget — don't delay auth)
  void convex.mutation(api.webbrain.touchToken, {
    numericId: row.numericId,
    last_used_at: Date.now(),
  });
  return {
    id: row.numericId,
    token_hash: row.token_hash,
    device_label: row.device_label ?? null,
    created_at: row.created_at,
    last_used_at: row.last_used_at ?? null,
    revoked_at: row.revoked_at ?? null,
  };
}

export async function revokeToken(id: number): Promise<void> {
  await convex.mutation(api.webbrain.revokeToken, {
    numericId: id,
    revoked_at: Date.now(),
  });
}

export function bearerFrom(req: NextRequest): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

export async function authExtension(req: NextRequest): Promise<TokenRow | null> {
  return validateToken(bearerFrom(req));
}
