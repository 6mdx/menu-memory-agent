import type { Candidate, Classification, Classifier } from "../../lib/memory/classify";
import { needsStrengthQuestion } from "../../lib/memory/rules";

export function fakeClassifier(overrides: Partial<Classification> = {}, onCall?: (c: Candidate) => void): Classifier {
  return {
    name: "fake",
    async classify(c) {
      onCall?.(c);
      return {
        isPreference: 0.95,
        scope: { choice: "permanent", p: 0.95 },
        strength: needsStrengthQuestion(c.fact.type) ? { choice: "soft", p: 0.9 } : null,
        decidedBy: "claude",
        model: "fake",
        latencyMs: 1,
        ...overrides,
      };
    },
  };
}

export const throwingClassifier: Classifier = {
  name: "throwing",
  classify: async () => { throw new Error("classifier must not be called"); },
};
