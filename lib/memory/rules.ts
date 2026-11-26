import type { Fact, FactInput, FactType, NewFact, Strength } from "./types";

export const SINGLE_VALUED: readonly FactType[] = ["diet", "budget", "spice"];

export function fixedStrength(type: FactType): Strength | null {
  if (type === "allergy" || type === "diet") return "hard";
  if (type === "like") return "soft";
  return null;
}

export function needsStrengthQuestion(type: FactType): boolean {
  return fixedStrength(type) === null;
}

/** Facts with the same key compete: single-valued types by type, like/dislike by target, allergies by allergen. */
export function factKey(f: FactInput): string {
  switch (f.type) {
    case "allergy": return `allergy:${f.value.allergen}`;
    case "like":
    case "dislike": return `pref:${f.value.target}`;
    default: return f.type;
  }
}

export function sameValue(a: FactInput, b: FactInput): boolean {
  return a.type === b.type && JSON.stringify(a.value) === JSON.stringify(b.value);
}

export type WritePlan =
  | { kind: "insert" }
  | { kind: "noop"; existingId: string }
  | { kind: "supersede"; oldId: string };

/** Deterministic conflict resolution. `active` = active facts for this user and conversation. */
export function planWrite(candidate: NewFact, active: Fact[]): WritePlan {
  const sameScope = active.filter(
    (f) => f.scope === candidate.scope && (candidate.scope === "permanent" || f.conversationId === candidate.conversationId),
  );
  const existing = sameScope.find((f) => factKey(f) === factKey(candidate));
  if (!existing) return { kind: "insert" };
  if (sameValue(existing, candidate) && existing.strength === candidate.strength) {
    return { kind: "noop", existingId: existing.id };
  }
  return { kind: "supersede", oldId: existing.id };
}

/** Scope precedence: inside a conversation, a conversation-scoped fact hides permanent facts with the same key. */
export function effectiveFacts(active: Fact[]): Fact[] {
  const conversationKeys = new Set(active.filter((f) => f.scope === "conversation").map(factKey));
  return active.filter((f) => f.scope === "conversation" || !conversationKeys.has(factKey(f)));
}
