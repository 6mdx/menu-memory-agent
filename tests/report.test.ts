import { describe, expect, it } from "vitest";
import { aggregate, formatStat, layer2Notes } from "../eval/report";

describe("report", () => {
  it("emits no Layer 2 notes when every variant is present without notes", () => {
    const present = { naive: {}, "structured-claude": {}, "structured-jev": {} };
    expect(layer2Notes(present)).toBe("");
  });

  it("notes a variant's run note and a missing variant's cut", () => {
    const out = layer2Notes({ naive: {}, "structured-claude": { note: "N" } });
    expect(out).toContain("**structured-claude:** N");
    expect(out).toContain("**structured-jev:** not run in Layer 2");
    expect(out).not.toContain("**naive:**");
    expect(out.startsWith("Notes:")).toBe(true);
  });

  it("notes a variant produced from a dirty working tree", () => {
    const out = layer2Notes({ naive: { dirty: true }, "structured-claude": { note: "N", dirty: true }, "structured-jev": {} });
    expect(out).toContain("- **naive:** produced from a working tree with uncommitted changes (meta.dirty).");
    expect(out).toContain("- **structured-claude:** N");
    expect(out).toContain("- **structured-claude:** produced from a working tree with uncommitted changes (meta.dirty).");
  });

  it("aggregates mean and range, ignoring NaN", () => {
    const a = aggregate([{ x: 0.1 }, { x: 0.3 }, { x: Number.NaN }], ["x"]);
    expect(a.x.mean).toBeCloseTo(0.2);
    expect(a.x).toMatchObject({ min: 0.1, max: 0.3, n: 2 });
  });

  it("formats rates, milliseconds and dollars", () => {
    expect(formatStat({ mean: 0.123, min: 0.1, max: 0.15, n: 3 }, "rate")).toBe("12.3% (10.0–15.0)");
    expect(formatStat({ mean: 0.5, min: 0.5, max: 0.5, n: 1 }, "rate")).toBe("50.0%");
    expect(formatStat({ mean: 1234.4, min: 1000, max: 1500, n: 3 }, "ms")).toBe("1234 ms (1000–1500)");
    expect(formatStat({ mean: 0.01234, min: 0.01, max: 0.015, n: 3 }, "usd")).toBe("$0.0123 (0.0100–0.0150)");
    expect(formatStat({ mean: Number.NaN, min: Number.NaN, max: Number.NaN, n: 0 }, "rate")).toBe("n/a");
  });
});
