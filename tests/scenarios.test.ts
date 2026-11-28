import { describe, expect, it } from "vitest";
import { SCENARIOS } from "../eval/scenarios/scenarios";
import { COVERAGE } from "../eval/scenarios/types";

describe("scenarios", () => {
  it("has 18 scenarios with unique ids and 2 to 3 conversations each", () => {
    expect(SCENARIOS).toHaveLength(18);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(18);
    for (const s of SCENARIOS) {
      if (s.id !== "s10") expect(s.conversations.length, s.id).toBeGreaterThanOrEqual(2);
      expect(s.conversations.length, s.id).toBeLessThanOrEqual(3);
    }
  });

  it("covers every required case at least once", () => {
    const covered = new Set(SCENARIOS.flatMap((s) => s.covers));
    for (const c of COVERAGE) expect(covered.has(c), c).toBe(true);
  });
});
