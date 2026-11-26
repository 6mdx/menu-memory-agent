import type { Classification, Classifier } from "./classify";
import { gate, type Thresholds } from "./gate";
import { planWrite } from "./rules";
import type { Store } from "./store";
import { allergenLabel, describeFact, type NewFact, type ProposeInput, toFactInput } from "./types";

export interface TurnState { clarified: boolean }

export interface ProposeContext {
  store: Store;
  classifier: Classifier | null;
  userId: string;
  conversationId: string;
  turnIndex: number;
  turnState: TurnState;
  thresholds?: Thresholds;
}

export type ProposeStatus =
  | "committed" | "superseded" | "duplicate" | "dropped" | "removed"
  | "needs_clarification" | "needs_confirmation" | "invalid" | "not_found";

export interface ProposeResult {
  status: ProposeStatus;
  message: string;
  question?: string;
  factId?: string;
  decidedBy?: string;
  classifier?: Pick<Classification, "decidedBy" | "model" | "latencyMs" | "usage">;
}

export async function proposeMemory(ctx: ProposeContext, input: ProposeInput): Promise<ProposeResult> {
  const parsed = toFactInput(input);
  if (!parsed.ok) return { status: "invalid", message: parsed.error };
  const fact = parsed.fact;

  if (fact.type === "allergy") {
    if (input.action === "remove") return removeAllergy(ctx, fact.value.allergen);
    const candidate: NewFact = {
      ...fact, strength: "hard", scope: "permanent", conversationId: null,
      sourceQuote: input.source_quote, confidence: 1, decidedBy: "rule",
    };
    const active = await ctx.store.activeFacts(ctx.userId, ctx.conversationId);
    const plan = planWrite(candidate, active);
    if (plan.kind === "noop") return { status: "duplicate", message: `Already known: ${describeFact(fact)}`, factId: plan.existingId };
    const saved = await ctx.store.insertFact(ctx.userId, candidate);
    return { status: "committed", message: `Saved: ${describeFact(fact)}. Dishes containing it are now excluded.`, factId: saved.id, decidedBy: "rule" };
  }

  if (input.action === "remove") {
    return { status: "invalid", message: "Only allergies are removed with propose_memory. Use forget_memory with the fact id." };
  }
  if (!ctx.classifier) throw new Error("propose_memory needs a classifier");

  const classification = await ctx.classifier.classify({ fact, sourceQuote: input.source_quote });
  const active = await ctx.store.activeFacts(ctx.userId, ctx.conversationId);
  const decision = gate({
    candidate: { ...fact, sourceQuote: input.source_quote },
    classification,
    active,
    conversationId: ctx.conversationId,
    alreadyClarifiedThisTurn: ctx.turnState.clarified,
    thresholds: ctx.thresholds,
  });
  const classifier = {
    decidedBy: classification.decidedBy, model: classification.model,
    latencyMs: classification.latencyMs, usage: classification.usage,
  };

  switch (decision.action) {
    case "drop":
      return { status: "dropped", message: `Not saved: ${decision.reason}.`, classifier };
    case "clarify":
      ctx.turnState.clarified = true;
      return { status: "needs_clarification", message: "Ask the user this question, then call propose_memory again with their answer included in source_quote.", question: decision.question, classifier };
    case "noop":
      return { status: "duplicate", message: `Already known: ${describeFact(fact)}`, factId: decision.existingId, classifier };
    case "commit": {
      const saved = await ctx.store.insertFact(ctx.userId, decision.fact);
      return { status: "committed", message: `Saved (${decision.fact.scope}, ${decision.fact.strength}): ${describeFact(fact)}`, factId: saved.id, decidedBy: decision.fact.decidedBy, classifier };
    }
    case "supersede": {
      const saved = await ctx.store.supersedeFact(ctx.userId, decision.supersedesId, decision.fact);
      return { status: "superseded", message: `Updated (${decision.fact.scope}, ${decision.fact.strength}): ${describeFact(fact)}`, factId: saved.id, decidedBy: decision.fact.decidedBy, classifier };
    }
  }
}

async function removeAllergy(ctx: ProposeContext, allergen: string): Promise<ProposeResult> {
  const active = await ctx.store.activeFacts(ctx.userId, ctx.conversationId);
  const existing = active.find((f) => f.type === "allergy" && f.value.allergen === allergen);
  if (!existing) return { status: "not_found", message: `No stored allergy to ${allergenLabel(allergen)}.` };

  const request = await ctx.store.findRemovalRequest(ctx.userId, ctx.conversationId, existing.id);
  // A confirmation is only valid in the turn right after it was requested.
  if (request && request.requestedAtTurn === ctx.turnIndex - 1) {
    await ctx.store.forgetFact(ctx.userId, existing.id);
    return { status: "removed", message: `Removed the ${allergenLabel(allergen)} allergy.`, factId: existing.id };
  }
  if (!request) await ctx.store.createRemovalRequest(ctx.userId, ctx.conversationId, existing.id, ctx.turnIndex);
  else if (request.requestedAtTurn < ctx.turnIndex - 1) {
    await ctx.store.refreshRemovalRequest(ctx.userId, ctx.conversationId, existing.id, ctx.turnIndex);
  }
  ctx.turnState.clarified = true;
  return {
    status: "needs_confirmation",
    message: "Allergy removals need the user's explicit confirmation in their next message. Ask the question and wait.",
    question: `Just to confirm: you are no longer allergic to ${allergenLabel(allergen)}, and I should stop filtering it out?`,
    factId: existing.id,
  };
}
