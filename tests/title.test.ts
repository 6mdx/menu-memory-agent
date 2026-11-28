import { describe, expect, it } from "vitest";
import { isUuid } from "../lib/chat/ids";
import { makeTitle, textOf } from "../lib/chat/title";

describe("makeTitle", () => {
  it("keeps short text and collapses whitespace", () => {
    expect(makeTitle("  Something   vegan\nplease ")).toBe("Something vegan please");
  });
  it("cuts at the last space at or before 40 characters and adds an ellipsis", () => {
    expect(makeTitle("Something vegan under 40 SAR please, thank you so much")).toBe("Something vegan under 40 SAR please,…");
  });
  it("cuts a long word at 40 characters", () => {
    expect(makeTitle("a".repeat(50))).toBe(`${"a".repeat(40)}…`);
  });
  it("returns an empty string for blank text", () => {
    expect(makeTitle("   ")).toBe("");
  });
});

describe("textOf", () => {
  it("joins text parts and ignores other parts", () => {
    expect(textOf([{ type: "text", text: "hi" }, { type: "tool-x" }, { type: "text", text: "there" }])).toBe("hi there");
  });
  it("tolerates junk", () => {
    expect(textOf([null, 3, { type: "text" }])).toBe("");
  });
});

describe("isUuid", () => {
  it("accepts a v4 uuid and rejects other strings", () => {
    expect(isUuid("3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});
