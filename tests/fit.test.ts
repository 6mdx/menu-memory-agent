import { describe, expect, it } from "vitest";
import { getItem } from "../lib/menu";
import { fitChecks } from "../lib/menu/fit";
import { fact } from "./helpers/facts";

const falafel = getItem("falafel-plate")!;
const paneer = getItem("chili-paneer-bites")!;
const shrimp = getItem("harissa-shrimp")!;

describe("fitChecks", () => {
  it("returns [] with no facts", () => {
    expect(fitChecks(falafel, [])).toEqual([]);
  });

  it("confirms allergies, diet, budget and spice", () => {
    expect(fitChecks(falafel, [
      fact({ type: "allergy", value: { allergen: "peanut" } }),
      fact({ type: "diet", value: { diet: "vegan" } }),
      fact({ type: "budget", value: { maxSar: 40 } }),
    ])).toEqual([
      { ok: true, label: "No peanut" },
      { ok: true, label: "Vegan" },
      { ok: true, label: "≤ 40 SAR" },
    ]);
  });

  it("labels tree nuts and other: allergens readably", () => {
    expect(fitChecks(falafel, [fact({ type: "allergy", value: { allergen: "tree_nut" } })])).toEqual([{ ok: true, label: "No tree nuts" }]);
    expect(fitChecks(paneer, [fact({ type: "allergy", value: { allergen: "other:mustard" } })])).toEqual([{ ok: true, label: "No mustard" }]);
  });

  it("never claims an allergen is absent when it is present", () => {
    expect(fitChecks(falafel, [fact({ type: "allergy", value: { allergen: "sesame" } })])).toEqual([{ ok: false, label: "Contains sesame" }]);
  });

  it("warns first when soft limits are bent, and caps at three", () => {
    const checks = fitChecks(shrimp, [
      fact({ type: "allergy", value: { allergen: "peanut" } }),
      fact({ type: "diet", value: { diet: "vegetarian" } }, { strength: "soft" }),
      fact({ type: "budget", value: { maxSar: 30 } }, { strength: "soft" }),
      fact({ type: "spice", value: { maxLevel: 1 } }, { strength: "soft" }),
    ]);
    expect(checks).toEqual([
      { ok: false, label: "Not vegetarian" },
      { ok: false, label: "Over your 30 SAR" },
      { ok: false, label: "Hotter than you like" },
    ]);
  });

  it("phrases spice limits and handles likes and dislikes", () => {
    expect(fitChecks(falafel, [fact({ type: "spice", value: { maxLevel: 0 } })])).toEqual([{ ok: true, label: "No spice" }]);
    expect(fitChecks(paneer, [fact({ type: "spice", value: { maxLevel: 2 } })])).toEqual([{ ok: true, label: "Spice ≤ medium" }]);
    expect(fitChecks(paneer, [fact({ type: "like", value: { target: "cheese" } }, { strength: "soft" })])).toEqual([{ ok: true, label: "Has cheese" }]);
    expect(fitChecks(paneer, [fact({ type: "like", value: { target: "lamb" } }, { strength: "soft" })])).toEqual([]);
    expect(fitChecks(falafel, [fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft" })])).toEqual([{ ok: false, label: "Contains cilantro" }]);
    expect(fitChecks(paneer, [fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft" })])).toEqual([]);
  });

  it("ignores a diet of none", () => {
    expect(fitChecks(shrimp, [fact({ type: "diet", value: { diet: "none" } })])).toEqual([]);
  });
});
