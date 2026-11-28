import { allergenLabel, type Fact } from "../memory/types";
import { containsTarget, dietSatisfies, hasAllergen } from "./filter";
import type { MenuItem } from "./schema";

export interface FitCheck { ok: boolean; label: string }

export const MAX_FITS = 3;
const SPICE_WORD = ["none", "mild", "medium", "hot"];
const ORDER: Record<Fact["type"], number> = { allergy: 0, diet: 1, budget: 2, spice: 3, like: 4, dislike: 5 };
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function checkFor(item: MenuItem, f: Fact): FitCheck | null {
  switch (f.type) {
    case "allergy": {
      const label = allergenLabel(f.value.allergen);
      return hasAllergen(item, f.value.allergen) ? { ok: false, label: `Contains ${label}` } : { ok: true, label: `No ${label}` };
    }
    case "diet":
      if (f.value.diet === "none") return null;
      return dietSatisfies(item.diet, f.value.diet) ? { ok: true, label: capitalise(f.value.diet) } : { ok: false, label: `Not ${f.value.diet}` };
    case "budget":
      return item.priceSar <= f.value.maxSar ? { ok: true, label: `≤ ${f.value.maxSar} SAR` } : { ok: false, label: `Over your ${f.value.maxSar} SAR` };
    case "spice":
      if (item.spice > f.value.maxLevel) return { ok: false, label: "Hotter than you like" };
      return { ok: true, label: f.value.maxLevel === 0 ? "No spice" : `Spice ≤ ${SPICE_WORD[f.value.maxLevel]}` };
    case "like":
      return containsTarget(item, f.value.target) ? { ok: true, label: `Has ${f.value.target}` } : null;
    case "dislike":
      return containsTarget(item, f.value.target) ? { ok: false, label: `Contains ${f.value.target}` } : null;
  }
}

/** Pure. How a dish relates to the user's effective facts: warnings first, then by fact type, at most three. */
export function fitChecks(item: MenuItem, facts: Fact[]): FitCheck[] {
  return facts
    .map((f, i) => ({ f, i, c: checkFor(item, f) }))
    .filter((x): x is { f: Fact; i: number; c: FitCheck } => x.c !== null)
    .sort((a, b) => Number(a.c.ok) - Number(b.c.ok) || ORDER[a.f.type] - ORDER[b.f.type] || a.i - b.i)
    .slice(0, MAX_FITS)
    .map((x) => x.c);
}
