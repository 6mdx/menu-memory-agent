import { describe, expect, it } from "vitest";
import { describeFact, normalizeAllergen, toFactInput } from "../lib/memory/types";

describe("toFactInput", () => {
  it("normalizes like/dislike targets", () => {
    expect(toFactInput({ type: "dislike", target: "  Cilantro " })).toEqual({
      ok: true, fact: { type: "dislike", value: { target: "cilantro" } },
    });
  });

  it("maps allergen words onto the enum and unknown ones onto other:", () => {
    expect(normalizeAllergen("Tree nuts")).toBe("tree_nut");
    expect(normalizeAllergen("walnuts")).toBe("tree_nut");
    expect(normalizeAllergen("shrimp")).toBe("shellfish");
    expect(normalizeAllergen("sesame")).toBe("sesame");
    expect(normalizeAllergen("Mango")).toBe("other:mango");
    expect(normalizeAllergen("other:kiwi")).toBe("other:kiwi");
  });

  it("builds each fact type from flat tool input", () => {
    expect(toFactInput({ type: "diet", diet: "vegetarian" })).toMatchObject({ ok: true, fact: { value: { diet: "vegetarian" } } });
    expect(toFactInput({ type: "budget", maxSar: 40 })).toMatchObject({ ok: true, fact: { value: { maxSar: 40 } } });
    expect(toFactInput({ type: "spice", maxLevel: 1 })).toMatchObject({ ok: true, fact: { value: { maxLevel: 1 } } });
    expect(toFactInput({ type: "allergy", allergen: "peanuts" })).toMatchObject({ ok: true, fact: { value: { allergen: "peanut" } } });
  });

  it("rejects missing or out-of-range values", () => {
    expect(toFactInput({ type: "diet" }).ok).toBe(false);
    expect(toFactInput({ type: "spice", maxLevel: 7 }).ok).toBe(false);
    expect(toFactInput({ type: "budget", maxSar: -5 }).ok).toBe(false);
    expect(toFactInput({ type: "like" }).ok).toBe(false);
  });
});

describe("describeFact", () => {
  it("renders human-readable labels", () => {
    expect(describeFact({ type: "allergy", value: { allergen: "tree_nut" } })).toBe("allergic to tree nuts");
    expect(describeFact({ type: "allergy", value: { allergen: "other:mango" } })).toBe("allergic to mango");
    expect(describeFact({ type: "diet", value: { diet: "vegetarian" } })).toBe("diet: vegetarian");
    expect(describeFact({ type: "budget", value: { maxSar: 40 } })).toBe("budget up to 40 SAR");
    expect(describeFact({ type: "spice", value: { maxLevel: 1 } })).toBe("spice up to level 1 (mild)");
    expect(describeFact({ type: "dislike", value: { target: "cilantro" } })).toBe("dislikes cilantro");
  });
});
