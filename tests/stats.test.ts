import { describe, expect, it } from "vitest";
import { costUsd } from "../eval/pricing";
import { mean, percentile, rate } from "../eval/stats";
import { mapLimit } from "../eval/common";

describe("stats", () => {
  it("computes mean, rate and nearest-rank percentiles", () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(Number.isNaN(mean([]))).toBe(true);
    expect(rate(1, 4)).toBe(0.25);
    expect(Number.isNaN(rate(0, 0))).toBe(true);
    const xs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(xs, 0.5)).toBe(50);
    expect(percentile(xs, 0.95)).toBe(100);
  });
});

describe("pricing", () => {
  it("prices tokens per million", () => {
    expect(costUsd("claude-sonnet-5-5", 1_000_000, 100_000)).toBeCloseTo(3);
    expect(costUsd("claude-haiku-5-5", 1_000_000, 1_000_000)).toBeCloseTo(0.6);
    expect(costUsd("jev-latest", 1_000_000, 5)).toBeCloseTo(0.042);
    expect(costUsd("unknown", 1, 1)).toBe(0);
  });
});

describe("mapLimit", () => {
  it("keeps order and respects the limit", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5], 2, async (x) => {
      running++; peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return x * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50]);
    expect(peak).toBe(2);
  });
});
