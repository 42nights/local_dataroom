import { NextResponse, type NextRequest } from "next/server";

// Optional shared passcode gate. Set APP_PASSCODE in .env.local to enable.
// Set the cookie via /unlock. Leave APP_PASSCODE unset to bypass entirely.
export function proxy(req: NextRequest) {
  const passcode = process.env.APP_PASSCODE;
  if (!passcode) return NextResponse.next();

  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/unlock") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    // Let link unfurlers (iMessage/Slack) fetch the OG preview card without the
    // passcode — it's a static branded image, no data room content.
    pathname.startsWith("/opengraph-image") ||
    // Token/secret-guarded routes carry their own auth (Bearer extension token,
    // CRON_SECRET, or the dr_auth cookie check inside /api/extension/connect)
    // and are called by clients that never send the cookie. The cookie gate
    // would 307 them to /unlock before their own auth runs, so bypass it here.
    pathname.startsWith("/api/webbrain") ||
    pathname.startsWith("/api/extension")
  ) {
    return NextResponse.next();
  }

  const cookie = req.cookies.get("dr_auth")?.value;
  if (cookie === passcode) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/unlock";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/unlock).*)"],
};
