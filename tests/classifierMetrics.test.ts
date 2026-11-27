import { describe, expect, it } from "vitest";
import { accuracy, chooseTau, reliability, scopePoints, type ScoredRow, sweep, TAUS } from "../eval/classifier/metrics";
import type { Classification } from "../lib/memory/classify";

const pred = (scope: "permanent" | "conversation", p: number, isPreference = 0.9, strength: Classification["strength"] = null): Classification => ({
  isPreference, scope: { choice: scope, p }, strength, decidedBy: "jev", model: "jev-latest", latencyMs: 100,
});

const rows: ScoredRow[] = [
  { id: "a", split: "dev", ambiguous: false, gold: { is_preference: true, scope: "permanent", strength: null }, pred: pred("permanent", 0.95) },
  { id: "b", split: "dev", ambiguous: false, gold: { is_preference: true, scope: "conversation", strength: "soft" }, pred: pred("conversation", 0.9, 0.9, { choice: "soft", p: 0.8 }) },
  { id: "c", split: "dev", ambiguous: true, gold: { is_preference: true, scope: "conversation", strength: null }, pred: pred("permanent", 0.6) },
  { id: "d", split: "dev", ambiguous: false, gold: { is_preference: false, scope: null, strength: null }, pred: pred("permanent", 0.7, 0.2) },
];

describe("classifier metrics", () => {
  it("computes per-question accuracy", () => {
    const a = accuracy(rows);
    expect(a.isPreference).toBe(1);
    expect(a.scope).toBeCloseTo(2 / 3);
    expect(a.strength).toBe(1);
  });

  it("sweeps tau over rows that reach the scope gate", () => {
    const [low, high] = sweep(rows, [0.5, 0.8]);
    expect(low).toMatchObject({ tau: 0.5, autoCommitRate: 1, clarifyRate: 0 });
    expect(low.autoCommitAccuracy).toBeCloseTo(2 / 3);
    expect(high).toMatchObject({ tau: 0.8, autoCommitAccuracy: 1, ambiguousClarifyRate: 1 });
    expect(high.autoCommitRate).toBeCloseTo(2 / 3);
  });

  it("chooses the lowest tau meeting the target", () => {
    expect(chooseTau(sweep(rows, TAUS), 0.95)).toBe(0.65);
    expect(chooseTau(sweep(rows, [0.5]), 0.95)).toBeNull();
  });

  it("computes ECE from scope confidence", () => {
    const r = reliability(scopePoints(rows), 10);
    expect(r.ece).toBeGreaterThan(0);
    expect(r.bins.reduce((n, b) => n + b.count, 0)).toBe(3);
  });

  it("lists ten taus from 0.50 to 0.95", () => {
    expect(TAUS).toEqual([0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]);
  });
});
