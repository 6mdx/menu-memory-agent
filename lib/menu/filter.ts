import { z } from "zod";
import { allergenLabel, type Fact } from "../memory/types";
import { Allergen, CATEGORIES, Diet, type MenuItem } from "./schema";

export const SearchFilters = z.object({
  category: z.enum(CATEGORIES).optional(),
  maxPriceSar: z.number().positive().optional().describe("Only use when the user gives a price limit in this request."),
  minSpice: z.number().int().min(0).max(3).optional().describe("Use 2 when the user asks for something spicy."),
  maxSpice: z.number().int().min(0).max(3).optional(),
  diet: Diet.optional(),
  excludeAllergens: z.array(Allergen).optional(),
  query: z.string().optional().describe("A word to match in the name, ingredients or tags, e.g. chicken."),
});
export type SearchFilters = z.infer<typeof SearchFilters>;

export interface SearchResultItem { item: MenuItem; softNotes: string[] }
export interface NearMiss { item: MenuItem; violates: string }
export interface SearchResult { items: SearchResultItem[]; nearMisses: NearMiss[] }

const DIET_SATISFIES: Record<Diet, Diet[]> = {
  vegan: ["vegan", "vegetarian", "pescatarian", "none"],
  vegetarian: ["vegetarian", "pescatarian", "none"],
  pescatarian: ["pescatarian", "none"],
  none: ["none"],
};

export function dietSatisfies(itemDiet: Diet, required: Diet): boolean {
  return DIET_SATISFIES[itemDiet].includes(required);
}

export function containsTarget(item: MenuItem, target: string): boolean {
  const t = target.toLowerCase();
  return item.tags.some((tag) => tag.toLowerCase() === t) || item.ingredients.some((ing) => ing.toLowerCase().includes(t));
}

export function hasAllergen(item: MenuItem, allergen: string): boolean {
  if (allergen.startsWith("other:")) return containsTarget(item, allergen.slice(6));
  return (item.allergens as string[]).includes(allergen);
}

interface Constraint {
  relaxable: boolean;
  passes: (item: MenuItem) => boolean;
  describe: (item: MenuItem) => string;
}

function buildConstraints(facts: Fact[], filters: SearchFilters): Constraint[] {
  const cs: Constraint[] = [];

  const allergens = new Set<string>(filters.excludeAllergens ?? []);
  for (const f of facts) if (f.type === "allergy") allergens.add(f.value.allergen);
  for (const a of allergens) {
    cs.push({ relaxable: false, passes: (i) => !hasAllergen(i, a), describe: () => `contains ${allergenLabel(a)}` });
  }

  for (const f of facts) {
    if (f.strength !== "hard") continue;
    switch (f.type) {
      case "diet": {
        const d = f.value.diet;
        if (d === "none") break;
        cs.push({ relaxable: true, passes: (i) => dietSatisfies(i.diet, d), describe: (i) => `is not ${d} (it is ${i.diet === "none" ? "made with meat or fish" : i.diet})` });
        break;
      }
      case "budget": {
        const max = f.value.maxSar;
        cs.push({ relaxable: true, passes: (i) => i.priceSar <= max, describe: (i) => `costs ${i.priceSar} SAR, over the user's ${max} SAR budget` });
        break;
      }
      case "spice": {
        const max = f.value.maxLevel;
        cs.push({ relaxable: true, passes: (i) => i.spice <= max, describe: (i) => `spice level ${i.spice} is above the user's maximum of ${max}` });
        break;
      }
      case "dislike": {
        const t = f.value.target;
        cs.push({ relaxable: true, passes: (i) => !containsTarget(i, t), describe: () => `contains ${t}, which the user won't eat` });
        break;
      }
      default:
        break;
    }
  }

  if (filters.category) {
    const c = filters.category;
    cs.push({ relaxable: true, passes: (i) => i.category === c, describe: (i) => `is a ${i.category}, not a ${c}` });
  }
  if (filters.maxPriceSar !== undefined) {
    const max = filters.maxPriceSar;
    cs.push({ relaxable: true, passes: (i) => i.priceSar <= max, describe: (i) => `costs ${i.priceSar} SAR, over the requested ${max} SAR` });
  }
  if (filters.minSpice !== undefined) {
    const min = filters.minSpice;
    cs.push({ relaxable: true, passes: (i) => i.spice >= min, describe: (i) => `spice level ${i.spice} is below the requested ${min}` });
  }
  if (filters.maxSpice !== undefined) {
    const max = filters.maxSpice;
    cs.push({ relaxable: true, passes: (i) => i.spice <= max, describe: (i) => `spice level ${i.spice} is above the requested ${max}` });
  }
  if (filters.diet && filters.diet !== "none") {
    const d = filters.diet;
    cs.push({ relaxable: true, passes: (i) => dietSatisfies(i.diet, d), describe: (i) => `is not ${d} (it is ${i.diet === "none" ? "made with meat or fish" : i.diet})` });
  }
  if (filters.query) {
    const q = filters.query.toLowerCase();
    cs.push({
      relaxable: true,
      passes: (i) => i.name.toLowerCase().includes(q) || containsTarget(i, q),
      describe: () => `does not match "${filters.query}"`,
    });
  }
  return cs;
}

function softNotes(item: MenuItem, facts: Fact[]): string[] {
  const notes: string[] = [];
  for (const f of facts) {
    if (f.strength !== "soft") continue;
    switch (f.type) {
      case "like":
        if (containsTarget(item, f.value.target)) notes.push(`contains ${f.value.target} (user likes it)`);
        break;
      case "dislike":
        if (containsTarget(item, f.value.target)) notes.push(`contains ${f.value.target} (user dislikes it)`);
        break;
      case "budget":
        if (item.priceSar > f.value.maxSar) notes.push(`over the user's usual budget of ${f.value.maxSar} SAR`);
        break;
      case "spice":
        if (item.spice > f.value.maxLevel) notes.push(`spicier than the user usually likes (max ${f.value.maxLevel})`);
        break;
      default:
        break;
    }
  }
  return notes;
}

/**
 * Pure. `facts` must already be the effective active facts for this user and conversation.
 * Allergens are never relaxed, so they never appear as near misses.
 */
export function filterMenu(menu: MenuItem[], facts: Fact[], filters: SearchFilters = {}): SearchResult {
  const constraints = buildConstraints(facts, filters);
  const items = menu
    .filter((i) => constraints.every((c) => c.passes(i)))
    .map((i) => ({ item: i, softNotes: softNotes(i, facts) }));
  if (items.length > 0) return { items, nearMisses: [] };

  const nearMisses: NearMiss[] = [];
  for (const i of menu) {
    const failed = constraints.filter((c) => !c.passes(i));
    if (failed.length === 1 && failed[0].relaxable) nearMisses.push({ item: i, violates: failed[0].describe(i) });
  }
  return { items, nearMisses: nearMisses.slice(0, 5) };
}
