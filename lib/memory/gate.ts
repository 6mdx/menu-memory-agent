import type { Classification } from "./classify";
import { fixedStrength, planWrite } from "./rules";
import { type Fact, type FactInput, type NewFact, preferencePhrase, type Scope } from "./types";

export interface Thresholds {
  isPreference: number;
  scope: number;
  strength: number;
}

/** scope = lowest tau with >= 95% auto-commit accuracy on the Layer 1 dev set (Jev). */
export const DEFAULT_THRESHOLDS: Thresholds = { isPreference: 0.5, scope: 0.8, strength: 0.8 };

export type GateDecision =
  | { action: "drop"; reason: string }
  | { action: "clarify"; question: string }
  | { action: "commit"; fact: NewFact }
  | { action: "supersede"; fact: NewFact; supersedesId: string }
  | { action: "noop"; existingId: string };

export interface GateInput {
  candidate: FactInput & { sourceQuote: string };
  classification: Classification;
  active: Fact[];
  conversationId: string;
  alreadyClarifiedThisTurn: boolean;
  thresholds?: Thresholds;
}

export function clarifyScopeQuestion(f: FactInput): string {
  return `Should I remember that you ${preferencePhrase(f)} from now on, or just for this conversation?`;
}

/** Pure. Decides what to do with a classified, non-allergy candidate. */
export function gate(input: GateInput): GateDecision {
  const t = input.thresholds ?? DEFAULT_THRESHOLDS;
  const c = input.classification;

  if (c.isPreference < t.isPreference) {
    return { action: "drop", reason: `not a preference (p=${c.isPreference.toFixed(2)})` };
  }

  let scope: Scope;
  if (c.scope.p >= t.scope) scope = c.scope.choice;
  else if (input.alreadyClarifiedThisTurn) scope = "conversation";
  else return { action: "clarify", question: clarifyScopeQuestion(input.candidate) };

  const strength =
    fixedStrength(input.candidate.type) ??
    (c.strength && c.strength.p >= t.strength ? c.strength.choice : "soft");

  const { sourceQuote, ...factInput } = input.candidate;
  const fact = {
    ...factInput,
    strength,
    scope,
    conversationId: scope === "conversation" ? input.conversationId : null,
    sourceQuote,
    confidence: c.scope.p,
    decidedBy: c.decidedBy,
  } as NewFact;

  const plan = planWrite(fact, input.active);
  if (plan.kind === "noop") return { action: "noop", existingId: plan.existingId };
  if (plan.kind === "supersede") return { action: "supersede", fact, supersedesId: plan.oldId };
  return { action: "commit", fact };
}
