import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db/ensure";
import { mintToken } from "@/lib/auth/extension";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

/**
 * Mints a Web Brain extension token. Gated by the same passcode as the rest of
 * the app: when APP_PASSCODE is set, the caller must have unlocked (the dr_auth
 * cookie). The /extension/connect page calls this after the user signs in, then
 * shows the raw token once for the user to paste into the extension.
 */
export async function POST(req: NextRequest) {
  ensureSchema();
  const passcode = process.env.APP_PASSCODE;
  if (passcode && req.cookies.get("dr_auth")?.value !== passcode) {
    return NextResponse.json(
      { error: "unlock the dataroom first" },
      { status: 401 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as { deviceLabel?: string };
  const label =
    typeof body.deviceLabel === "string" ? body.deviceLabel.slice(0, 80) : null;
  const { token, id } = mintToken(label ?? undefined);
  audit("webbrain_token_mint", "token", id, { deviceLabel: label });
  return NextResponse.json({ token });
}
