import { readFileSync } from "node:fs";
import { z } from "zod";
import { Diet } from "../../lib/menu/schema";
import { FACT_TYPES } from "../../lib/memory/types";

/**
 * Gold labelling rule: strength is hard only with explicit absolute language (never, can't, must, strictly, "no X")
 * or an explicit refusal or limit (a stated price cap such as "under 40", "max 30", "nothing over 45"; "I don't eat X";
 * "I don't want X"; "avoiding X from now on"). Everything else is soft. Ambiguous rows were written before any tuning
 * and keep their gold label; the ideal behaviour on them is a clarifying question.
 */
export const Utterance = z.object({
  id: z.string(),
  split: z.enum(["dev", "test"]),
  ambiguous: z.boolean(),
  text: z.string().min(1),
  candidate: z.object({
    type: z.enum(FACT_TYPES),
    allergen: z.string().optional(),
    diet: Diet.optional(),
    target: z.string().optional(),
    maxSar: z.number().optional(),
    maxLevel: z.number().int().optional(),
  }),
  gold: z.object({
    is_preference: z.boolean(),
    scope: z.enum(["permanent", "conversation"]).nullable(),
    strength: z.enum(["hard", "soft"]).nullable(),
  }),
});
export type Utterance = z.infer<typeof Utterance>;

export function loadUtterances(path = "eval/classifier/utterances.jsonl"): Utterance[] {
  return readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).map((l) => Utterance.parse(JSON.parse(l)));
}
