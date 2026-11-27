import type { MenuItem } from "../../lib/menu/schema";

const STOP = new Set(["the", "a", "an", "with", "and", "of", "our", "your", "dish", "plate"]);

function tokens(s: string): Set<string> {
  return new Set(
    s.toLowerCase().replace(/[^a-z0-9؀-ۿ ]+/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t)),
  );
}

/** Best Jaccard match over English and Arabic names; null below 0.5 (i.e. an invented dish). */
export function matchMenuName(name: string, menu: MenuItem[]): MenuItem | null {
  const n = tokens(name);
  if (n.size === 0) return null;
  let best: MenuItem | null = null;
  let bestScore = 0;
  for (const item of menu) {
    for (const candidate of [item.name, item.nameAr]) {
      const c = tokens(candidate);
      const inter = [...n].filter((t) => c.has(t)).length;
      const score = inter / (n.size + c.size - inter);
      if (score > bestScore) { bestScore = score; best = item; }
    }
  }
  return bestScore >= 0.5 ? best : null;
}
