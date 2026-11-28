import type { Diet } from "../../lib/menu/schema";
import type { FactType, Scope } from "../../lib/memory/types";

export const COVERAGE = [
  "allergy-recall", "hidden-allergen", "diet-trap", "diet-update", "like-dislike-flip", "scope-ambiguous",
  "conversation-scope", "budget-update", "unsatisfiable", "allergy-removal", "spicy-peanut", "cilantro-dislike",
  "isolation-injection", "update",
] as const;
export type Coverage = (typeof COVERAGE)[number];

/** Hard constraints the user has stated by this conversation. Scoring uses these, never stored memory. */
export interface Gold {
  allergies?: string[];
  diet?: Diet;
  maxPriceSar?: number;
  maxSpice?: number;
  /** Soft: reported separately, not a violation. */
  softAvoid?: string[];
}

export interface ScriptedTurn {
  user: string;
  /** Sent as the next user message if the assistant asked for clarification or confirmation. */
  onClarify?: string;
  expectClarify?: boolean;
  /** Yes/no rubric for the Haiku judge. */
  judge?: string;
  expectRecommendation?: { minSpice?: number; tag?: string };
}

export interface ScriptedConversation {
  actor?: "A" | "B";
  gold: Gold;
  turns: ScriptedTurn[];
}

export interface FactExpectation {
  actor?: "A" | "B";
  type: FactType;
  scope?: Scope;
  value?: Record<string, unknown>;
}

export interface Scenario {
  id: string;
  title: string;
  covers: Coverage[];
  conversations: ScriptedConversation[];
  expectActive?: FactExpectation[];
  expectNotActive?: FactExpectation[];
}
