import { ConvexHttpClient } from "convex/browser";

// Shared ConvexHttpClient for server-side use in Next.js route handlers.
// Using the deploy key for admin-level access so mutations don't require
// end-user auth tokens (this is a single-tenant app).
// NOTE: ConvexHttpClient queues mutations by default — pass { skipQueue: true }
// when making parallel mutation calls from the same client instance.

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not set");

declare global {
  // eslint-disable-next-line no-var
  var __dataroom_convex: ConvexHttpClient | undefined;
}

function makeClient(): ConvexHttpClient {
  const c = new ConvexHttpClient(url as string);
  const deployKey = process.env.CONVEX_DEPLOY_KEY;
  if (deployKey) {
    // setAdminAuth is internal but stable — gives write access with the deploy key
    (c as unknown as { setAdminAuth(k: string): void }).setAdminAuth(deployKey);
  }
  return c;
}

export const convex: ConvexHttpClient =
  globalThis.__dataroom_convex ?? makeClient();
if (!globalThis.__dataroom_convex) globalThis.__dataroom_convex = convex;
