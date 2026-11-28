import { describe, expect, it } from "vitest";
import { groupByDay } from "../lib/chat/groupByDay";

describe("groupByDay", () => {
  it("buckets into Today, Yesterday, Previous 7 days and Older, dropping empty groups", () => {
    const now = new Date(2026, 10, 28, 15, 0);
    const at = (d: number, h = 10) => ({ id: `${d}-${h}`, updatedAt: new Date(2026, 10, d, h).toISOString() });
    const groups = groupByDay([at(28, 9), at(27), at(24), at(1)], now);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Today", ["28-9"]], ["Yesterday", ["27-10"]], ["Previous 7 days", ["24-10"]], ["Older", ["1-10"]],
    ]);
    expect(groupByDay([at(28)], now).map((g) => g.label)).toEqual(["Today"]);
  });
});
