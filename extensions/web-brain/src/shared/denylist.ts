// Default denylist — financial / sensitive domains
const DEFAULT_PATTERNS = [
  "*.bank.*",
  "chase.com",
  "bankofamerica.com",
  "wellsfargo.com",
  "citi.com",
  "citibank.com",
  "usbank.com",
  "pnc.com",
  "tdbank.com",
  "capitalone.com",
  "paypal.com",
  "venmo.com",
  "cashapp.com",
  "zelle.com",
  "schwab.com",
  "fidelity.com",
  "vanguard.com",
  "etrade.com",
  "robinhood.com",
  "coinbase.com",
  "binance.com",
  "kraken.com",
  "turbotax.com",
  "hrblock.com",
  "irs.gov",
  "ssn.gov",
  "socialsecurity.gov",
  "medicare.gov",
  "medicaid.gov",
];

function patternToRegex(pattern: string): RegExp {
  // Convert glob-style patterns (*.foo.com) to regex
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape special chars except *
    .replace(/\\\*/g, ".*"); // convert * back to .*
  return new RegExp(`(^|\\.)${escaped}$`, "i");
}

export function isDenylisted(url: string, extraPatterns: string[] = []): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return false;
  }

  const allPatterns = [...DEFAULT_PATTERNS, ...extraPatterns];
  return allPatterns.some((p) => {
    const trimmed = p.trim();
    if (!trimmed) return false;
    try {
      return patternToRegex(trimmed).test(hostname);
    } catch {
      return false;
    }
  });
}

export { DEFAULT_PATTERNS };
