import { convex } from "../db";
import { COMPLIANCE_MODEL, DATAROOM_COMPLIANCE_LEVEL } from "../constants";
import { regexComplianceScan, REGEX_PASS_VERSION } from "./regex";
import { llmComplianceScan, COMPLIANCE_PROMPT_VERSION } from "./llm";
import {
  highestSeverity,
  type ChunkCompliance,
  type ComplianceLabel,
  type DocumentComplianceRow,
  type Finding,
  type Severity,
} from "./types";
import { api } from "../../convex/_generated/api";

export * from "./types";
export { REGEX_PASS_VERSION, regexComplianceScan } from "./regex";
export {
  COMPLIANCE_PROMPT_VERSION,
  llmComplianceScan,
  ComplianceFindingsSchema,
} from "./llm";

function uniq<T>(xs: T[]): T[] {
  return Array.from(new Set(xs));
}

export type ComplianceResult = {
  labels: ComplianceLabel[];
  severity: Severity;
  findings: Finding[];
  chunkCompliance: ChunkCompliance[];
  llmRan: boolean;
};

export async function runCompliancePass(args: {
  documentId: number;
  contentHash: string;
  scrubbed: string;
  chunkTexts: string[];
}): Promise<ComplianceResult> {
  const { documentId, contentHash, scrubbed, chunkTexts } = args;

  const regexFindings = regexComplianceScan(scrubbed);
  const llmFindings =
    DATAROOM_COMPLIANCE_LEVEL !== "off"
      ? await llmComplianceScan(scrubbed, { contentHash })
      : [];
  const llmRan =
    DATAROOM_COMPLIANCE_LEVEL !== "off" && Boolean(process.env.ANTHROPIC_API_KEY);

  const findings = [...regexFindings, ...llmFindings];
  const labels = uniq(findings.map((f) => f.label)) as ComplianceLabel[];
  const severity = highestSeverity(findings);
  const docLabels: ComplianceLabel[] = labels.length ? labels : ["clean"];

  await convex.mutation(api.compliance.upsertDocumentCompliance, {
    document_id: documentId,
    labels_json: JSON.stringify(docLabels),
    highest_severity: severity,
    findings_json: JSON.stringify(findings),
    regex_pass_version: REGEX_PASS_VERSION,
    llm_pass_version: llmRan ? COMPLIANCE_PROMPT_VERSION : undefined,
    llm_pass_model: llmRan ? COMPLIANCE_MODEL : undefined,
    scanned_at: Date.now(),
  });

  const chunkCompliance: ChunkCompliance[] = chunkTexts.map(() => ({
    labels: docLabels,
    severity,
  }));

  return { labels: docLabels, severity, findings, chunkCompliance, llmRan };
}

export async function getDocumentCompliance(
  documentId: number,
): Promise<DocumentComplianceRow | null> {
  const row = await convex.query(api.compliance.getDocumentCompliance, {
    document_id: documentId,
  });
  if (!row) return null;
  return {
    id: 0, // not used downstream
    document_id: row.document_id,
    labels_json: row.labels_json,
    highest_severity: row.highest_severity as Severity,
    findings_json: row.findings_json,
    regex_pass_version: row.regex_pass_version,
    llm_pass_version: row.llm_pass_version ?? null,
    llm_pass_model: row.llm_pass_model ?? null,
    scanned_at: row.scanned_at,
  };
}

export type ComplianceSummary = {
  total_documents: number;
  scanned_documents: number;
  by_severity: Record<Severity, number>;
  by_label: Record<string, number>;
  top_offenders: Array<{
    document_id: number;
    title: string;
    severity: Severity;
    labels: ComplianceLabel[];
  }>;
  last_full_scan_at: number | null;
};

const SEVERITY_RANK: Record<Severity, number> = { clean: 0, warn: 1, block: 2 };

export async function complianceSummary(): Promise<ComplianceSummary> {
  const data = await convex.query(api.compliance.complianceSummaryData, {});

  type SummaryRow = {
    document_id: number;
    labels_json: string;
    highest_severity: string;
    scanned_at: number;
    title: string;
  };

  const bySeverity: Record<Severity, number> = { clean: 0, warn: 0, block: 0 };
  const byLabel: Record<string, number> = {};
  let lastScan: number | null = null;

  for (const r of data.rows as SummaryRow[]) {
    const sev = r.highest_severity as Severity;
    bySeverity[sev] = (bySeverity[sev] ?? 0) + 1;
    const labels = JSON.parse(r.labels_json) as ComplianceLabel[];
    for (const l of labels) {
      if (l === "clean") continue;
      byLabel[l] = (byLabel[l] ?? 0) + 1;
    }
    if (lastScan === null || r.scanned_at > lastScan) lastScan = r.scanned_at;
  }

  const topOffenders = (data.rows as SummaryRow[])
    .filter((r) => r.highest_severity !== "clean")
    .sort(
      (a, b) =>
        SEVERITY_RANK[b.highest_severity as Severity] -
          SEVERITY_RANK[a.highest_severity as Severity] ||
        b.scanned_at - a.scanned_at,
    )
    .slice(0, 10)
    .map((r) => ({
      document_id: r.document_id,
      title: r.title,
      severity: r.highest_severity as Severity,
      labels: JSON.parse(r.labels_json) as ComplianceLabel[],
    }));

  return {
    total_documents: data.total_documents,
    scanned_documents: data.rows.length,
    by_severity: bySeverity,
    by_label: byLabel,
    top_offenders: topOffenders,
    last_full_scan_at: lastScan,
  };
}

export async function rescanDocument(
  documentId: number,
): Promise<ComplianceResult | null> {
  const doc = await convex.query(api.documents.getDocumentByNumericId, {
    numericId: documentId,
  });
  if (!doc) return null;

  type ChunkRow = { chunk_index: number; text: string };
  const chunkRows = (await convex.query(api.chunks.getChunksByDocument, {
    document_id: documentId,
  })) as ChunkRow[];

  const chunkTexts = chunkRows
    .slice()
    .sort((a, b) => a.chunk_index - b.chunk_index)
    .map((c) => c.text);
  const scrubbed = chunkTexts.join("\n\n");

  const result = await runCompliancePass({
    documentId,
    contentHash: doc.content_hash,
    scrubbed,
    chunkTexts,
  });

  // Update per-chunk compliance in parallel batches
  await Promise.all(
    chunkRows.map((c, i) => {
      const cc = result.chunkCompliance[i];
      return convex.mutation(api.chunks.updateChunkCompliance, {
        document_id: documentId,
        chunk_index: c.chunk_index,
        compliance_labels_json: JSON.stringify(cc.labels),
        compliance_severity: cc.severity,
      });
    }),
  );

  return result;
}
