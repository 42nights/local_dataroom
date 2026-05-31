import { scrubSecrets } from "../scrubber";

/**
 * Web Brain's sensitive-info pre-scan. Runs on every capture BEFORE it touches
 * the LLM or storage. Two layers:
 *   1. The dataroom's existing `scrubSecrets` (API keys, tokens, private keys,
 *      JWTs) — reused, not re-implemented.
 *   2. Web Brain's PII patterns below (SSN, credit card, IBAN, email, phone).
 *
 * Heuristic: > DROP_THRESHOLD redactions in one capture means the page probably
 * contained form data we shouldn't have grabbed (a settings page, a banking
 * dashboard the denylist missed). The whole capture is dropped — never sent to
 * the LLM, never stored. Logged for audit, with kinds but never raw values.
 */

type Pattern = { kind: string; re: RegExp };

// Run order matters: longer/more-specific digit runs (CC, SSN, intl phone) are
// redacted before the looser US-phone pattern can grab a subset of their digits.
const PII_PATTERNS: Pattern[] = [
  { kind: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { kind: "credit-card", re: /\b(?:\d[ -]?){13,16}\d\b/g },
  { kind: "iban", re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/g },
  { kind: "email", re: /\b[\w._%+-]+@[\w.-]+\.\w{2,}\b/g },
  // International phone with an explicit +CC prefix (e.g. +44 20 7946 0958).
  { kind: "intl-phone", re: /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}/g },
  { kind: "us-phone", re: /\b\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g },
];

// "Soft" kinds are often-public (a byline email, a contact-page phone). "Hard"
// kinds (SSN, card, IBAN, and every secret/key from scrubSecrets) are never
// something we want near the LLM or storage. The drop decision weights them
// very differently — see shouldDrop.
const SOFT_KINDS = new Set(["email", "us-phone", "intl-phone"]);

/** Back-compat: the simple "many redactions" bar (used in the mass-form rule). */
export const DROP_THRESHOLD = 5;

export type WebBrainScrubResult = {
  scrubbed: string;
  redactionCount: number;
  /** drop=true → the caller must NOT store or send this capture. See shouldDrop. */
  drop: boolean;
  /** kinds of things redacted (e.g. ["email","ssn"]) — never raw values. */
  kinds: string[];
};

/**
 * A capture is dropped when it looks like sensitive form/account data rather
 * than an article that happens to mention contact info:
 *   - ≥ 2 HARD matches (multiple SSNs/cards/keys) — definitely sensitive, or
 *   - ≥ 1 HARD match alongside several others (hard PII in a busy context), or
 *   - a flood of redactions of any kind (a form, a directory dump).
 * A blog post with one author email + one office phone is redacted but KEPT.
 */
function shouldDrop(kinds: string[]): boolean {
  const hard = kinds.filter((k) => !SOFT_KINDS.has(k)).length;
  const total = kinds.length;
  return hard >= 2 || (hard >= 1 && total > DROP_THRESHOLD) || total > 12;
}

export function scrubCapture(text: string): WebBrainScrubResult {
  // 1. Secrets/keys via the shared scrubber.
  const secretPass = scrubSecrets(text);
  let scrubbed = secretPass.text;
  const kinds: string[] = secretPass.matches.map((m) => m.kind);
  let count = secretPass.matches.length;

  // 2. PII on the already-secret-scrubbed text.
  for (const { kind, re } of PII_PATTERNS) {
    re.lastIndex = 0;
    scrubbed = scrubbed.replace(re, () => {
      count++;
      kinds.push(kind);
      return `[REDACTED:${kind}]`;
    });
  }

  return {
    scrubbed,
    redactionCount: count,
    drop: shouldDrop(kinds),
    kinds,
  };
}
