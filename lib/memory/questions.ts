import { describeFact, type FactInput } from "./types";

export const QUESTIONS = {
  isPreference:
    "Does `utterance` state the speaker's own food preference, restriction or constraint (for this meal or in general), rather than asking a question, describing someone else, or making small talk?",
  scope: {
    text: "Does the preference in `utterance` apply to the speaker in general (from now on), or only to the current meal or conversation?",
    options: {
      permanent: "It describes the speaker in general or from now on, e.g. 'I'm vegetarian', 'I hate cilantro', 'my budget is 50'.",
      conversation: "It is limited to now, today, tonight, this meal or this order, e.g. 'not in the mood for spicy today', 'just this once'.",
    },
  },
  strength: {
    text: "How firm is the constraint in `utterance`?",
    options: {
      hard: "A firm rule the speaker wants never broken, signalled by words like never, can't, must, strictly, no matter what.",
      soft: "A leaning or taste that can be traded off, e.g. prefer, not a big fan, usually, rather not.",
    },
  },
} as const;

export interface Candidate {
  fact: FactInput;
  sourceQuote: string;
  context?: string;
}

export function buildState(c: Candidate): Record<string, string> {
  return {
    utterance: c.sourceQuote,
    proposed_fact: describeFact(c.fact),
    recent_context: c.context ?? "",
  };
}
