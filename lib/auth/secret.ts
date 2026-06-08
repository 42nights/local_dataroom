import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** Constant-time string compare. Returns false on length mismatch. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Reads a shared secret from `Authorization: Bearer <secret>` or `x-cron-secret`. */
function presentedSecret(req: NextRequest): string | undefined {
  const bearer = (req.headers.get("authorization") ?? "").match(
    /^Bearer\s+(.+)$/i,
  )?.[1]?.trim();
  if (bearer) return bearer;
  const header = req.headers.get("x-cron-secret");
  return header ?? undefined;
}

/**
 * Validates a request against an env-stored shared secret (Bearer or
 * x-cron-secret header). When `secret` is unset/empty the gate is open — this
 * preserves the documented local-dev behavior. Never reads the secret from the
 * query string (URLs leak into access logs).
 */
export function secretAuthorized(req: NextRequest, secret: string | undefined): boolean {
  if (!secret) return true;
  const presented = presentedSecret(req);
  return !!presented && safeEqual(presented, secret);
}

/**
 * Guards privileged admin endpoints (compliance rescan/summary). Authorized
 * when ADMIN_SECRET matches the Bearer/x-cron-secret header, OR when the
 * APP_PASSCODE dr_auth cookie is present (an unlocked operator). When neither
 * ADMIN_SECRET nor APP_PASSCODE is configured the gate is open (local dev).
 */
export function adminAuthorized(req: NextRequest): boolean {
  const adminSecret = process.env.ADMIN_SECRET;
  if (adminSecret && secretAuthorized(req, adminSecret)) return true;

  const passcode = process.env.APP_PASSCODE;
  if (passcode && req.cookies.get("dr_auth")?.value === passcode) return true;

  // No admin credential configured at all → open for local dev.
  return !adminSecret && !passcode;
}
