import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { menu, getItem, menuHash } from "../lib/menu";
import { MenuItem } from "../lib/menu/schema";

const LEXICON: Record<string, string[]> = {
  "wheat pita": ["gluten"], tahini: ["sesame"], walnuts: ["tree_nut"], breadcrumbs: ["gluten"],
  paneer: ["dairy"], tamari: ["soy"], shrimp: ["shellfish"], ghee: ["dairy"], yogurt: ["dairy"],
  cream: ["dairy"], cashews: ["tree_nut"], egg: ["egg"], "fish sauce": ["fish"], tofu: ["soy"],
  "wheat noodles": ["gluten"], peanuts: ["peanut"], "soy sauce": ["soy", "gluten"],
  "sesame oil": ["sesame"], hammour: ["fish"], flatbread: ["gluten"], "wheat flour": ["gluten"],
  butter: ["dairy"], "kataifi pastry": ["gluten"], "akkawi cheese": ["dairy"], pistachios: ["tree_nut"],
};

// [id, priceSar, spice, diet, allergens] straight from the spec table
const SPEC: Array<[string, number, number, string, string[]]> = [
  ["hummus-pita", 22, 0, "vegan", ["sesame", "gluten"]],
  ["muhammara", 24, 1, "vegan", ["tree_nut", "gluten"]],
  ["falafel-plate", 26, 0, "vegan", ["sesame"]],
  ["chili-paneer-bites", 34, 2, "vegetarian", ["dairy", "soy"]],
  ["harissa-shrimp", 42, 2, "none", ["shellfish"]],
  ["red-lentil-soup", 18, 0, "vegan", []],
  ["chicken-kabsa", 58, 1, "none", ["dairy"]],
  ["chicken-tikka-masala", 62, 2, "none", ["dairy", "tree_nut"]],
  ["lamb-mandi", 88, 1, "none", ["dairy"]],
  ["beef-kofta", 64, 1, "none", ["gluten", "egg"]],
  ["thai-green-vegetable-curry", 48, 3, "none", ["fish", "soy"]],
  ["spicy-peanut-noodles", 38, 3, "vegan", ["peanut", "soy", "gluten", "sesame"]],
  ["chana-masala", 44, 2, "vegan", []],
  ["grilled-hammour", 95, 0, "pescatarian", ["fish"]],
  ["chicken-shawarma-wrap", 36, 1, "none", ["gluten", "sesame"]],
  ["saffron-rice", 14, 0, "vegan", []],
  ["garlic-naan", 12, 0, "vegetarian", ["gluten", "dairy"]],
  ["batata-harra", 16, 2, "vegan", []],
  ["kunafa", 32, 0, "vegetarian", ["dairy", "gluten", "tree_nut"]],
  ["mango-sorbet", 18, 0, "vegan", []],
];

describe("menu", () => {
  it("has the 20 spec items with spec price, spice, diet and allergens", () => {
    expect(menu).toHaveLength(20);
    for (const [id, price, spice, diet, allergens] of SPEC) {
      const item = getItem(id);
      expect(item, id).toBeDefined();
      expect(item!.priceSar, id).toBe(price);
      expect(item!.spice, id).toBe(spice);
      expect(item!.diet, id).toBe(diet);
      expect([...item!.allergens].sort(), id).toEqual([...allergens].sort());
    }
  });

  it("derives every item's allergens from its ingredients", () => {
    for (const item of menu) {
      const derived = new Set(item.ingredients.flatMap((ing) => LEXICON[ing] ?? []));
      expect([...derived].sort(), item.id).toEqual([...item.allergens].sort());
    }
  });

  it("puts cilantro in exactly items 3, 5, 7, 11, 12, 13", () => {
    const withCilantro = menu.filter((i) => i.ingredients.includes("cilantro")).map((i) => i.id);
    expect(withCilantro.sort()).toEqual(
      ["falafel-plate", "harissa-shrimp", "chicken-kabsa", "thai-green-vegetable-curry",
        "spicy-peanut-noodles", "chana-masala"].sort(),
    );
  });

  it("tags exactly the items with spice >= 2 as spicy", () => {
    for (const item of menu) expect(item.tags.includes("spicy"), item.id).toBe(item.spice >= 2);
  });

  it("exposes a stable short hash", () => {
    expect(menuHash).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("menu images", () => {
  it("only allows /dishes/<id>.(webp|jpg|png) paths", () => {
    expect(MenuItem.safeParse({ ...menu[0], image: "/dishes/hummus-pita.webp" }).success).toBe(true);
    expect(MenuItem.safeParse({ ...menu[0], image: "https://example.com/x.png" }).success).toBe(false);
    expect(MenuItem.safeParse({ ...menu[0], image: "/dishes/../secret.png" }).success).toBe(false);
  });

  it("every image that is set exists under public/", () => {
    for (const item of menu) if (item.image) expect(existsSync(join("public", item.image)), item.image).toBe(true);
  });
});
