import { describe, it, expect } from "vitest";
import { defaultWindow } from "../lib/webbrain/consolidate";

const DAY = 24 * 60 * 60 * 1000;

describe("defaultWindow", () => {
  const now = 1_900_000_000_000;

  it("daily is the trailing 1 day", () => {
    const w = defaultWindow("daily", now);
    expect(w.end).toBe(now);
    expect(w.start).toBe(now - DAY);
  });

  it("weekly is the trailing 7 days", () => {
    const w = defaultWindow("weekly", now);
    expect(w.start).toBe(now - 7 * DAY);
  });

  it("monthly is the trailing 30 days", () => {
    const w = defaultWindow("monthly", now);
    expect(w.start).toBe(now - 30 * DAY);
  });
});
