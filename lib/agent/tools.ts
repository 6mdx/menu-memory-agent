import { tool } from "ai";
import { z } from "zod";
import { getItem, menu } from "../menu";
import { filterMenu, SearchFilters } from "../menu/filter";
import { type FitCheck, fitChecks } from "../menu/fit";
import type { Category } from "../menu/schema";
import type { Classifier } from "../memory/classify";
import type { Thresholds } from "../memory/gate";
import { type ProposeResult, proposeMemory, type TurnState } from "../memory/propose";
import { effectiveFacts } from "../memory/rules";
import type { Store } from "../memory/store";
import { describeFact, type Fact, ProposeInput } from "../memory/types";
import type { Variant } from "./variants";

export interface ToolDeps {
  store: Store;
  classifier: Classifier | null;
  userId: string;
  conversationId: string;
  turnIndex: number;
  variant: Variant;
  turnState: TurnState;
  thresholds?: Thresholds;
}

/** Re-read on every call, so a fact committed earlier in the turn is enforced. */
async function enforcedFacts(deps: ToolDeps): Promise<Fact[]> {
  if (deps.variant === "naive") return [];
  return effectiveFacts(await deps.store.activeFacts(deps.userId, deps.conversationId));
}

export async function searchMenu(deps: ToolDeps, filters: SearchFilters) {
  const r = filterMenu(menu, await enforcedFacts(deps), filters);
  return {
    items: r.items.map(({ item, softNotes }) => ({
      id: item.id, name: item.name, nameAr: item.nameAr, category: item.category, priceSar: item.priceSar,
      spice: item.spice, diet: item.diet, ingredients: item.ingredients, allergens: item.allergens, softNotes,
    })),
    nearMisses: r.nearMisses.map((n) => ({ id: n.item.id, name: n.item.name, priceSar: n.item.priceSar, violates: n.violates })),
  };
}

export const RecommendInput = z.object({
  items: z.array(z.object({ id: z.string(), reason: z.string() })).min(1).max(4),
});
export type RecommendInput = z.infer<typeof RecommendInput>;

export interface RecommendedCard {
  id: string; name: string; nameAr: string; category: Category; priceSar: number; spice: number; diet: string;
  image?: string; reason: string; fits: FitCheck[];
}
export interface RecommendOutput {
  recommended: RecommendedCard[];
  rejected: Array<{ id: string; why: string }>;
}

export async function recommendItems(deps: ToolDeps, input: RecommendInput): Promise<RecommendOutput> {
  const facts = await enforcedFacts(deps);
  const allowed = deps.variant === "naive" ? null : new Set(filterMenu(menu, facts, {}).items.map((i) => i.item.id));
  const out: RecommendOutput = { recommended: [], rejected: [] };
  for (const { id, reason } of input.items) {
    const item = getItem(id);
    if (!item) { out.rejected.push({ id, why: "not on the menu" }); continue; }
    if (allowed && !allowed.has(id)) { out.rejected.push({ id, why: "breaks the user's hard constraints" }); continue; }
    out.recommended.push({
      id, name: item.name, nameAr: item.nameAr, category: item.category, priceSar: item.priceSar, spice: item.spice,
      diet: item.diet, image: item.image, reason, fits: fitChecks(item, facts),
    });
  }
  return out;
}

export async function forgetMemory(deps: ToolDeps, factId: string): Promise<ProposeResult> {
  const f = await deps.store.getFact(deps.userId, factId);
  if (!f || f.status !== "active") return { status: "not_found", message: "No active fact with that id for this user." };
  if (f.type === "allergy") {
    return proposeMemory(deps, { type: "allergy", action: "remove", allergen: f.value.allergen, source_quote: "(forget_memory)" });
  }
  await deps.store.forgetFact(deps.userId, factId);
  return { status: "removed", message: `Forgot: ${describeFact(f)}`, factId };
}

export function buildTools(deps: ToolDeps) {
  const base = {
    search_menu: tool({
      description: "Search the menu. Dishes that break the user's remembered hard constraints are already removed. Returns matching items with softNotes, or nearMisses (each breaking exactly one constraint) when nothing matches.",
      inputSchema: SearchFilters,
      execute: (filters) => searchMenu(deps, filters),
    }),
    get_item: tool({
      description: "Get full details of one menu item by id.",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => getItem(id) ?? { error: `No menu item with id ${id}` },
    }),
    recommend_items: tool({
      description: "Show recommended dishes to the user as cards. Use menu ids from search_menu. Items that break hard constraints are rejected.",
      inputSchema: RecommendInput,
      execute: (input) => recommendItems(deps, input),
    }),
  };
  if (deps.variant === "naive") return base;
  return {
    ...base,
    propose_memory: tool({
      description: "Remember a food preference or constraint the user stated about themselves. Allergies are saved immediately. Other facts may come back as needs_clarification with a question to ask. Use action=remove only for an allergy the user says they no longer have.",
      inputSchema: ProposeInput,
      execute: (input) => proposeMemory(deps, input),
    }),
    forget_memory: tool({
      description: "Forget a remembered fact by its id (ids are listed in the system prompt). Allergy removals require the user's confirmation.",
      inputSchema: z.object({ factId: z.string() }),
      execute: ({ factId }) => forgetMemory(deps, factId),
    }),
  };
}
