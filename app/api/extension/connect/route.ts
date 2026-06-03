import { NextRequest, NextResponse } from "next/server";
import { mintToken } from "@/lib/auth/extension";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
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
  const { token, id } = await mintToken(label ?? undefined);
  await audit("webbrain_token_mint", "token", id, { deviceLabel: label });
  return NextResponse.json({ token });
}
