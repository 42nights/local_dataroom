import { describe, it, expect } from "vitest";
import { scrubCapture } from "../lib/webbrain/scrubber";

describe("scrubCapture", () => {
  it("redacts an SSN", () => {
    const r = scrubCapture("My SSN is 123-45-6789 ok");
    expect(r.scrubbed).toContain("[REDACTED:ssn]");
    expect(r.scrubbed).not.toContain("123-45-6789");
    expect(r.kinds).toContain("ssn");
  });

  it("redacts a credit card number", () => {
    const r = scrubCapture("card 4111 1111 1111 1111 here");
    expect(r.scrubbed).toContain("[REDACTED:credit-card]");
    expect(r.scrubbed).not.toContain("4111");
  });

  it("redacts an IBAN", () => {
    const r = scrubCapture("IBAN: GB82WEST12345698765432 thanks");
    expect(r.scrubbed).toContain("[REDACTED:iban]");
  });

  it("redacts API keys via the shared secret scrubber", () => {
    const r = scrubCapture("key sk-ant-abc1234567890abcdef1234567890 end");
    expect(r.scrubbed).toContain("[REDACTED:anthropic-key]");
    expect(r.scrubbed).not.toContain("sk-ant-abc");
    expect(r.kinds).toContain("anthropic-key");
  });

  it("redacts emails and phones", () => {
    const r = scrubCapture("reach me at jane.doe@example.com or (415) 555-1234");
    expect(r.scrubbed).toContain("[REDACTED:email]");
    expect(r.scrubbed).toContain("[REDACTED:us-phone]");
    expect(r.scrubbed).not.toContain("jane.doe@example.com");
  });

  it("leaves clean text untouched and never drops it", () => {
    const text = "Postgres connection pooling reduces latency under load.";
    const r = scrubCapture(text);
    expect(r.scrubbed).toBe(text);
    expect(r.redactionCount).toBe(0);
    expect(r.drop).toBe(false);
  });

  it("DROPS a capture with multiple hard-sensitive matches (SSN + card)", () => {
    const r = scrubCapture("SSN 123-45-6789 and card 4111 1111 1111 1111");
    expect(r.drop).toBe(true);
  });

  it("DROPS hard PII mixed into a busy capture (SSN + several emails)", () => {
    const text =
      "SSN 123-45-6789 contacts " +
      Array.from({ length: 5 }, (_, i) => `u${i}@c.com`).join(" ");
    const r = scrubCapture(text);
    expect(r.drop).toBe(true);
  });

  it("does NOT drop a contact page with several emails (soft PII — redact, keep)", () => {
    const text = Array.from({ length: 6 }, (_, i) => `user${i}@corp.com`).join(" ");
    const r = scrubCapture(text);
    expect(r.redactionCount).toBe(6);
    expect(r.drop).toBe(false); // soft-only → kept (but redacted)
    expect(r.scrubbed).not.toContain("@corp.com");
  });

  it("DROPS on a flood of redactions (form / directory dump)", () => {
    const text = Array.from({ length: 13 }, (_, i) => `u${i}@c.com`).join(" ");
    const r = scrubCapture(text);
    expect(r.drop).toBe(true); // total > 12 → mass-redaction
  });

  it("does not drop a single soft match", () => {
    const r = scrubCapture("Reach the author at jane@example.com.");
    expect(r.drop).toBe(false);
  });

  it("never echoes a raw secret in the kinds list", () => {
    const r = scrubCapture("ghp_1234567890abcdef1234567890ABCDEF1234");
    expect(r.kinds.join(",")).not.toContain("ghp_1234");
  });
});
