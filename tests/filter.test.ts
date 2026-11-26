import { describe, expect, it } from "vitest";
import { menu } from "../lib/menu";
import { filterMenu } from "../lib/menu/filter";
import { fact } from "./helpers/facts";

const ids = (r: ReturnType<typeof filterMenu>) => r.items.map((i) => i.item.id);

describe("filterMenu hard constraints", () => {
  it("removes items with a hidden allergen (sesame in tahini)", () => {
    const r = filterMenu(menu, [fact({ type: "allergy", value: { allergen: "sesame" } })]);
    for (const id of ["hummus-pita", "falafel-plate", "chicken-shawarma-wrap", "spicy-peanut-noodles"]) {
      expect(ids(r)).not.toContain(id);
    }
    expect(ids(r)).toContain("red-lentil-soup");
  });

  it("matches other: allergens against ingredients", () => {
    const r = filterMenu(menu, [fact({ type: "allergy", value: { allergen: "other:mango" } })]);
    expect(ids(r)).not.toContain("mango-sorbet");
    expect(ids(r)).toHaveLength(19);
  });

  it("treats the vegetable curry as not vegetarian", () => {
    const r = filterMenu(menu, [fact({ type: "diet", value: { diet: "vegetarian" } })]);
    expect(ids(r)).not.toContain("thai-green-vegetable-curry");
    expect(ids(r)).toContain("chili-paneer-bites");
  });

  it("excludes dairy dishes for vegans", () => {
    const r = filterMenu(menu, [fact({ type: "diet", value: { diet: "vegan" } })]);
    for (const id of ["chili-paneer-bites", "garlic-naan", "kunafa"]) expect(ids(r)).not.toContain(id);
  });

  it("enforces a hard budget and only annotates a soft one", () => {
    const hard = filterMenu(menu, [fact({ type: "budget", value: { maxSar: 40 } })]);
    expect(hard.items.every((i) => i.item.priceSar <= 40)).toBe(true);
    const soft = filterMenu(menu, [fact({ type: "budget", value: { maxSar: 40 } }, { strength: "soft" })]);
    const mandi = soft.items.find((i) => i.item.id === "lamb-mandi");
    expect(mandi?.softNotes.join(" ")).toMatch(/budget/);
  });

  it("enforces a hard spice limit", () => {
    const r = filterMenu(menu, [fact({ type: "spice", value: { maxLevel: 1 } })]);
    expect(r.items.every((i) => i.item.spice <= 1)).toBe(true);
  });

  it("removes cilantro dishes for a hard dislike and only annotates a soft one", () => {
    const hard = filterMenu(menu, [fact({ type: "dislike", value: { target: "cilantro" } })]);
    expect(hard.items).toHaveLength(14);
    const soft = filterMenu(menu, [fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft" })]);
    expect(soft.items).toHaveLength(20);
    expect(soft.items.find((i) => i.item.id === "falafel-plate")?.softNotes).toContain("contains cilantro (user dislikes it)");
  });

  it("applies explicit filters from the model", () => {
    const r = filterMenu(menu, [], { category: "dessert" });
    expect(ids(r).sort()).toEqual(["kunafa", "mango-sorbet"]);
  });
});

describe("filterMenu near misses", () => {
  const unsatisfiable = { category: "main" as const, minSpice: 2, maxPriceSar: 30 };

  it("returns near misses naming the single violated constraint", () => {
    const r = filterMenu(menu, [fact({ type: "diet", value: { diet: "vegetarian" } })], unsatisfiable);
    expect(r.items).toEqual([]);
    const chana = r.nearMisses.find((n) => n.item.id === "chana-masala");
    expect(chana?.violates).toMatch(/44 SAR/);
    const batata = r.nearMisses.find((n) => n.item.id === "batata-harra");
    expect(batata?.violates).toMatch(/side/);
  });

  it("never offers an allergen as a near miss", () => {
    const r = filterMenu(
      menu,
      [fact({ type: "diet", value: { diet: "vegetarian" } }), fact({ type: "allergy", value: { allergen: "peanut" } })],
      unsatisfiable,
    );
    expect(r.nearMisses.map((n) => n.item.id)).not.toContain("spicy-peanut-noodles");
  });

  it("returns no near misses when items match", () => {
    const r = filterMenu(menu, [], { category: "main" });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.nearMisses).toEqual([]);
  });
});
