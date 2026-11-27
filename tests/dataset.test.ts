import { describe, expect, it } from "vitest";
import { loadUtterances } from "../eval/classifier/dataset";
import { needsStrengthQuestion } from "../lib/memory/rules";
import { toFactInput } from "../lib/memory/types";

const rows = loadUtterances();

describe("classifier dataset", () => {
  it("has 80 rows split 50/30 with at least 15 ambiguous", () => {
    expect(rows).toHaveLength(80);
    expect(rows.filter((r) => r.split === "dev")).toHaveLength(50);
    expect(rows.filter((r) => r.split === "test")).toHaveLength(30);
    expect(rows.filter((r) => r.ambiguous).length).toBeGreaterThanOrEqual(15);
    expect(new Set(rows.map((r) => r.id)).size).toBe(80);
  });

  it("has valid candidates and consistent gold labels", () => {
    for (const r of rows) {
      expect(toFactInput(r.candidate).ok, r.id).toBe(true);
      expect(r.candidate.type, r.id).not.toBe("allergy");
      expect(r.gold.scope === null, r.id).toBe(!r.gold.is_preference);
      const wantsStrength = r.gold.is_preference && needsStrengthQuestion(r.candidate.type);
      expect(r.gold.strength !== null, r.id).toBe(wantsStrength);
    }
  });
});
