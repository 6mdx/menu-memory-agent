import { describe, expect, it } from "vitest";
import { parseTimeoutMs } from "../lib/agent/variants";

describe("parseTimeoutMs", () => {
  it("defaults to 1500 for unset, empty, junk or non-positive values", () => {
    for (const raw of [undefined, "", "abc", "-5", "0"]) expect(parseTimeoutMs(raw)).toBe(1500);
  });
  it("uses a valid positive number", () => {
    expect(parseTimeoutMs("800")).toBe(800);
  });
});
