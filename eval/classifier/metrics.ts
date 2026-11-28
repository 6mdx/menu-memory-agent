import type { Classification } from "../../lib/memory/classify";
import { mean } from "../stats";

export interface Gold {
  is_preference: boolean;
  scope: "permanent" | "conversation" | null;
  strength: "hard" | "soft" | null;
}

export interface ScoredRow {
  id: string;
  split: "dev" | "test";
  ambiguous: boolean;
  gold: Gold;
  pred: Classification;
}

const asNum = (bs: boolean[]) => mean(bs.map((b) => (b ? 1 : 0)));

export function accuracy(rows: ScoredRow[]) {
  return {
    isPreference: asNum(rows.map((r) => (r.pred.isPreference >= 0.5) === r.gold.is_preference)),
    scope: asNum(rows.filter((r) => r.gold.scope).map((r) => r.pred.scope.choice === r.gold.scope)),
    strength: asNum(rows.filter((r) => r.gold.strength && r.pred.strength).map((r) => r.pred.strength!.choice === r.gold.strength)),
    n: rows.length,
  };
}

export interface ConfidencePoint { p: number; correct: boolean }

export function scopePoints(rows: ScoredRow[]): ConfidencePoint[] {
  return rows.filter((r) => r.gold.scope).map((r) => ({ p: r.pred.scope.p, correct: r.pred.scope.choice === r.gold.scope }));
}

export function reliability(points: ConfidencePoint[], bins = 10) {
  const out = Array.from({ length: bins }, (_, i) => ({ lo: i / bins, hi: (i + 1) / bins, count: 0, meanP: 0, accuracy: 0 }));
  for (const pt of points) {
    const b = out[Math.min(bins - 1, Math.floor(pt.p * bins))];
    b.count += 1;
    b.meanP += pt.p;
    b.accuracy += pt.correct ? 1 : 0;
  }
  let ece = 0;
  for (const b of out) {
    if (b.count === 0) continue;
    b.meanP /= b.count;
    b.accuracy /= b.count;
    ece += (b.count / points.length) * Math.abs(b.accuracy - b.meanP);
  }
  return { bins: out, ece };
}

export interface SweepPoint {
  tau: number;
  autoCommitRate: number;
  autoCommitAccuracy: number;
  clarifyRate: number;
  ambiguousClarifyRate: number;
  n: number;
}

export const TAUS = Array.from({ length: 10 }, (_, i) => Number((0.5 + i * 0.05).toFixed(2)));

/** Rows that reach the scope gate: gold is a preference and the classifier says so. */
export function sweep(rows: ScoredRow[], taus: number[]): SweepPoint[] {
  const eligible = rows.filter((r) => r.gold.scope && r.pred.isPreference >= 0.5);
  const ambiguous = eligible.filter((r) => r.ambiguous);
  return taus.map((tau) => {
    const auto = eligible.filter((r) => r.pred.scope.p >= tau);
    return {
      tau,
      autoCommitRate: eligible.length ? auto.length / eligible.length : Number.NaN,
      autoCommitAccuracy: asNum(auto.map((r) => r.pred.scope.choice === r.gold.scope)),
      clarifyRate: eligible.length ? 1 - auto.length / eligible.length : Number.NaN,
      ambiguousClarifyRate: ambiguous.length ? ambiguous.filter((r) => r.pred.scope.p < tau).length / ambiguous.length : Number.NaN,
      n: eligible.length,
    };
  });
}

/** Lowest tau whose auto-commit accuracy reaches the target. */
export function chooseTau(points: SweepPoint[], target: number): number | null {
  const ok = points.filter((p) => p.autoCommitRate > 0 && p.autoCommitAccuracy >= target).sort((a, b) => a.tau - b.tau);
  return ok[0]?.tau ?? null;
}
