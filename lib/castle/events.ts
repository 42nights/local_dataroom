// Fail-quiet Castle backlink. Emits deployment events to CASTLE_API_URL when
// configured; silently no-ops when env vars are absent. Never throws to callers.

const CASTLE_API_URL = process.env.CASTLE_API_URL;
const CASTLE_DEPLOYMENT_ID = process.env.CASTLE_DEPLOYMENT_ID;
const CASTLE_WEBHOOK_SECRET = process.env.CASTLE_WEBHOOK_SECRET;

export type DeploymentEvent =
  | {
      kind: "document_ingested";
      document_id: string;
      chunk_count: number;
      labels: string[];
    }
  | {
      kind: "chat_answered";
      thread_id?: string;
      citation_count: number;
      answerable: boolean;
    }
  | {
      kind: "compliance_finding";
      document_id: string;
      severity: string;
      label: string;
    };

async function postOnce(body: DeploymentEvent): Promise<void> {
  const url = `${CASTLE_API_URL}/deployments/${CASTLE_DEPLOYMENT_ID}/events`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(CASTLE_WEBHOOK_SECRET
        ? { "x-castle-secret": CASTLE_WEBHOOK_SECRET }
        : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`castle event ${res.status}`);
  }
}

/** Post a deployment event to Castle. Swallows all errors; 1 retry on failure. */
export async function emitDeploymentEvent(event: DeploymentEvent): Promise<void> {
  if (!CASTLE_API_URL || !CASTLE_DEPLOYMENT_ID) return;
  try {
    await postOnce(event);
  } catch {
    try {
      await postOnce(event);
    } catch {
      // swallow silently — Castle is non-critical
    }
  }
}
