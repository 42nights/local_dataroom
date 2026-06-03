// Tenant/branding env contract. All vars are optional — defaults preserve the
// existing "Dataroom" brand so local dev needs zero new env vars.
//
// Consumed by layout, AppShell footer, Anthropic/OpenAI cost-attribution fields,
// and the Castle events emitter.

export type Tenant = {
  slug: string | undefined;
  displayName: string;
  publicUrl: string | undefined;
  logoUrl: string | undefined;
  primaryColor: string | undefined;
};

export const tenant: Tenant = {
  slug: process.env.DATAROOM_TENANT_SLUG || undefined,
  displayName: process.env.DATAROOM_TENANT_DISPLAY_NAME || "Dataroom",
  publicUrl: process.env.DATAROOM_TENANT_PUBLIC_URL || undefined,
  logoUrl: process.env.DATAROOM_LOGO_URL || undefined,
  primaryColor: process.env.DATAROOM_PRIMARY_COLOR || undefined,
};

const TENANT_REQUIRED = [
  "DATAROOM_TENANT_SLUG",
  "DATAROOM_TENANT_PUBLIC_URL",
  "CASTLE_DEPLOYMENT_ID",
  "CASTLE_API_URL",
] as const;

/** Throws listing missing vars only when tenant mode is active. No-op otherwise. */
export function requireTenantEnv(): void {
  const isTenantMode =
    !!process.env.DATAROOM_TENANT_SLUG || process.env.TENANT_MODE === "tenant";
  if (!isTenantMode) return;

  const missing = TENANT_REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(
      `Tenant mode is active but required env vars are missing: ${missing.join(", ")}`,
    );
  }
}
