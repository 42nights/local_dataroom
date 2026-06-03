import { convex } from "./db";
import { api } from "../convex/_generated/api";

export async function audit(
  action: string,
  targetType: string,
  targetId: string | number,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await convex.mutation(api.audit.insertAudit, {
    action,
    target_type: targetType,
    target_id: String(targetId),
    metadata_json: metadata ? JSON.stringify(metadata) : undefined,
    ts: Date.now(),
  });
}

export async function recentAuditLog(limit = 50) {
  return convex.query(api.audit.recentAudit, { limit });
}
