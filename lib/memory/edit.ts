import { z } from "zod";
import { Diet } from "../menu/schema";
import { fixedStrength } from "./rules";
import { FactNotFoundError, type Store } from "./store";
import { type Fact, toFactInput } from "./types";

export const FactPatch = z.object({
  allergen: z.string().optional(),
  diet: Diet.optional(),
  target: z.string().optional(),
  maxSar: z.number().optional(),
  maxLevel: z.number().int().optional(),
  strength: z.enum(["hard", "soft"]).optional(),
});
export type FactPatch = z.infer<typeof FactPatch>;

export type EditResult = { ok: true; fact: Fact } | { ok: false; status: 400 | 404; error: string };

/** Panel edits count as the user's confirmation, including for allergies. */
export async function editFact(store: Store, userId: string, factId: string, patch: FactPatch): Promise<EditResult> {
  const old = await store.getFact(userId, factId);
  if (!old || old.status !== "active") return { ok: false, status: 404, error: "Fact not found" };
  const { strength, ...fields } = patch;
  const parsed = toFactInput({ type: old.type, ...fields });
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  try {
    const fact = await store.supersedeFact(userId, old.id, {
      ...parsed.fact,
      strength: fixedStrength(old.type) ?? strength ?? old.strength,
      scope: old.scope,
      conversationId: old.conversationId,
      sourceQuote: "(edited in the preferences panel)",
      confidence: 1,
      decidedBy: "user_edit",
    });
    return { ok: true, fact };
  } catch (err) {
    if (err instanceof FactNotFoundError) return { ok: false, status: 404, error: "Fact not found" };
    throw err;
  }
}
