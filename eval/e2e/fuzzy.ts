import type { MenuItem } from "../../lib/menu/schema";

const STOP = new Set(["the", "a", "an", "with", "and", "of", "our", "your", "dish", "plate"]);
const ARABIC = /^[؀-ۿ]+$/;
/** Arabic definite article and its common clitic forms; longest first. */
const AR_PREFIXES = ["وال", "بال", "لل", "ال"];

function stripArabicPrefix(t: string): string {
  if (!ARABIC.test(t)) return t;
  for (const p of AR_PREFIXES) {
    if (t.startsWith(p) && t.length - p.length >= 2) return t.slice(p.length);
  }
  return t;
}

function tokens(s: string): Set<string> {
  return new Set(
    s.toLowerCase().replace(/[^a-z0-9؀-ۿ ]+/g, " ").split(/\s+/)
      .filter((t) => t && !STOP.has(t))
      .map(stripArabicPrefix),
  );
}

/**
 * Match a dish name the model wrote against the menu (English and Arabic names).
 * Accepts an exact token match, or Jaccard >= 0.5 with a single best item (a tie, or a name contained in several dishes, is ambiguous), or a name whose
 * every token is contained in exactly one menu item's name (e.g. "Shawarma"). Otherwise null (an invented dish).
 */
export function matchMenuName(name: string, menu: MenuItem[]): MenuItem | null {
  const n = tokens(name);
  if (n.size === 0) return null;
  let best: MenuItem | null = null;
  let bestScore = 0;
  let tied = false;
  const contained = new Set<MenuItem>();
  for (const item of menu) {
    let itemBest = 0;
    for (const candidate of [item.name, item.nameAr]) {
      const c = tokens(candidate);
      const inter = [...n].filter((t) => c.has(t)).length;
      if (inter === n.size) contained.add(item);
      itemBest = Math.max(itemBest, inter / (n.size + c.size - inter));
    }
    if (itemBest > bestScore) { bestScore = itemBest; best = item; tied = false; }
    else if (itemBest === bestScore && itemBest > 0) tied = true;
  }
  if (bestScore === 1) return best;
  if (bestScore >= 0.5) return tied || contained.size > 1 ? null : best;
  return contained.size === 1 ? [...contained][0] : null;
}
