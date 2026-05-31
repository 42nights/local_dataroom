// Client-side PII scrubber — mirrors backend rules.
// Drops captures with > 5 redactions to avoid sending sensitive pages at all.

const DROP_THRESHOLD = 5;

const PATTERNS: Array<{ name: string; regex: RegExp; replacement: string }> = [
  {
    name: "SSN",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: "[SSN]",
  },
  {
    name: "CreditCard",
    // Visa, MC, Amex, Discover with optional separators
    regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12})(?:[- ]?[0-9]{4})*\b/g,
    replacement: "[CARD]",
  },
  {
    name: "IBAN",
    regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}(?:[A-Z0-9]?){0,16}\b/g,
    replacement: "[IBAN]",
  },
  {
    name: "APIKeySkOpenai",
    regex: /\bsk-[A-Za-z0-9]{20,}\b/g,
    replacement: "[API_KEY]",
  },
  {
    name: "APIKeyGitHub",
    regex: /\bghp_[A-Za-z0-9]{36,}\b/g,
    replacement: "[API_KEY]",
  },
  {
    name: "APIKeyGeneric",
    // Anything that looks like key=<long hex/base64>
    regex: /(?:api[_-]?key|secret|token)[\s:=]+["']?([A-Za-z0-9/+_\-.]{32,})["']?/gi,
    replacement: "[API_KEY]",
  },
  {
    name: "Email",
    regex: /\b[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}\b/g,
    replacement: "[EMAIL]",
  },
  {
    name: "USPhone",
    regex: /\b(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g,
    replacement: "[PHONE]",
  },
];

export interface ScrubResult {
  scrubbed: string;
  redactionCount: number;
  dropped: boolean;
}

export function clientScrub(text: string): ScrubResult {
  let result = text;
  let totalCount = 0;

  for (const { regex, replacement } of PATTERNS) {
    const matches = result.match(regex);
    if (matches) {
      totalCount += matches.length;
      result = result.replace(regex, replacement);
    }
  }

  return {
    scrubbed: result,
    redactionCount: totalCount,
    dropped: totalCount > DROP_THRESHOLD,
  };
}
