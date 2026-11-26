import { z } from "zod";
import { ALLERGENS, Allergen, Diet } from "../menu/schema";

export const FACT_TYPES = ["allergy", "diet", "like", "dislike", "budget", "spice"] as const;
export type FactType = (typeof FACT_TYPES)[number];
export type Scope = "permanent" | "conversation";
export type Strength = "hard" | "soft";
export type FactStatus = "active" | "superseded" | "forgotten";
export type DecidedBy = "jev" | "claude" | "fallback" | "rule" | "user_edit";

export const normalizeTarget = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const ALLERGEN_SYNONYMS: Record<string, string> = {
  nut: "tree_nut", nuts: "tree_nut", tree_nuts: "tree_nut", walnut: "tree_nut", walnuts: "tree_nut",
  cashew: "tree_nut", cashews: "tree_nut", pistachio: "tree_nut", pistachios: "tree_nut",
  almond: "tree_nut", almonds: "tree_nut", peanuts: "peanut", shrimp: "shellfish", prawns: "shellfish",
  crab: "shellfish", lobster: "shellfish", wheat: "gluten", milk: "dairy", lactose: "dairy",
  cheese: "dairy", eggs: "egg", sesame_seeds: "sesame", tahini: "sesame", soya: "soy",
};

export function normalizeAllergen(raw: string): string {
  const lowered = normalizeTarget(raw);
  if (lowered.startsWith("other:")) return `other:${normalizeTarget(lowered.slice(6))}`;
  const key = lowered.replace(/ /g, "_");
  if ((ALLERGENS as readonly string[]).includes(key)) return key;
  if (ALLERGEN_SYNONYMS[key]) return ALLERGEN_SYNONYMS[key];
  return `other:${lowered}`;
}

export const AllergyTarget = z.union([Allergen, z.string().regex(/^other:[a-z][a-z \-]*$/)]);

export const FactInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("allergy"), value: z.object({ allergen: AllergyTarget }) }),
  z.object({ type: z.literal("diet"), value: z.object({ diet: Diet }) }),
  z.object({ type: z.literal("like"), value: z.object({ target: z.string().min(1) }) }),
  z.object({ type: z.literal("dislike"), value: z.object({ target: z.string().min(1) }) }),
  z.object({ type: z.literal("budget"), value: z.object({ maxSar: z.number().positive() }) }),
  z.object({ type: z.literal("spice"), value: z.object({ maxLevel: z.number().int().min(0).max(3) }) }),
]);
export type FactInput = z.infer<typeof FactInput>;

/** Flat shape used by the propose_memory tool (Anthropic tool schemas must be a plain object). */
export const ProposeInput = z.object({
  type: z.enum(FACT_TYPES),
  action: z.enum(["add", "remove"]).default("add")
    .describe('"remove" is only for allergies the user says they no longer have.'),
  allergen: z.string().optional()
    .describe("For type=allergy: gluten, dairy, egg, peanut, tree_nut, sesame, soy, fish, shellfish, or the ingredient name for anything else."),
  diet: Diet.optional().describe("For type=diet. Use none when the user no longer follows a diet."),
  target: z.string().optional().describe("For type=like/dislike: one ingredient or dish style, e.g. cilantro, lamb, fried, spicy."),
  maxSar: z.number().optional().describe("For type=budget: maximum price per dish in SAR."),
  maxLevel: z.number().int().optional().describe("For type=spice: highest acceptable spice level, 0 none, 1 mild, 2 medium, 3 hot."),
  source_quote: z.string().min(1).describe("The user's own words. After a clarifying question, include both the original statement and the answer."),
});
export type ProposeInput = z.infer<typeof ProposeInput>;

export type FlatFactFields = Pick<ProposeInput, "type" | "allergen" | "diet" | "target" | "maxSar" | "maxLevel">;

export function toFactInput(p: FlatFactFields): { ok: true; fact: FactInput } | { ok: false; error: string } {
  let value: Record<string, unknown>;
  switch (p.type) {
    case "allergy": value = { allergen: p.allergen ? normalizeAllergen(p.allergen) : undefined }; break;
    case "diet": value = { diet: p.diet }; break;
    case "like":
    case "dislike": value = { target: p.target ? normalizeTarget(p.target) : undefined }; break;
    case "budget": value = { maxSar: p.maxSar }; break;
    case "spice": value = { maxLevel: p.maxLevel }; break;
  }
  const parsed = FactInput.safeParse({ type: p.type, value });
  if (parsed.success) return { ok: true, fact: parsed.data };
  return { ok: false, error: `Invalid ${p.type} value: ${parsed.error.issues.map((i) => i.message).join("; ")}` };
}

export interface FactMeta {
  id: string;
  userId: string;
  strength: Strength;
  scope: Scope;
  conversationId: string | null;
  status: FactStatus;
  supersedesId: string | null;
  sourceQuote: string;
  confidence: number | null;
  decidedBy: DecidedBy;
  createdAt: Date;
}
export type Fact = FactInput & FactMeta;

export type NewFact = FactInput & {
  strength: Strength;
  scope: Scope;
  conversationId: string | null;
  sourceQuote: string;
  confidence: number | null;
  decidedBy: DecidedBy;
};

const SPICE_LABEL = ["none", "mild", "medium", "hot"];

export function allergenLabel(allergen: string): string {
  return allergen.startsWith("other:") ? allergen.slice(6) : allergen.replace("tree_nut", "tree nuts").replace(/_/g, " ");
}

export function describeFact(f: FactInput): string {
  switch (f.type) {
    case "allergy": return `allergic to ${allergenLabel(f.value.allergen)}`;
    case "diet": return `diet: ${f.value.diet}`;
    case "like": return `likes ${f.value.target}`;
    case "dislike": return `dislikes ${f.value.target}`;
    case "budget": return `budget up to ${f.value.maxSar} SAR`;
    case "spice": return `spice up to level ${f.value.maxLevel} (${SPICE_LABEL[f.value.maxLevel]})`;
  }
}

/** Second-person phrase used in clarifying questions: "Should I remember that you ...". */
export function preferencePhrase(f: FactInput): string {
  switch (f.type) {
    case "allergy": return `are allergic to ${allergenLabel(f.value.allergen)}`;
    case "diet": return f.value.diet === "none" ? "don't follow a special diet" : `eat ${f.value.diet}`;
    case "like": return `like ${f.value.target}`;
    case "dislike": return `don't like ${f.value.target}`;
    case "budget": return `want to stay under ${f.value.maxSar} SAR per dish`;
    case "spice": return `want nothing spicier than level ${f.value.maxLevel} (${SPICE_LABEL[f.value.maxLevel]})`;
  }
}
