import type { Fact, FactInput, FactMeta } from "../../lib/memory/types";

let counter = 0;

/** Builds an in-memory Fact. Defaults: hard, permanent, active. Later calls get later createdAt. */
export function fact(input: FactInput, meta: Partial<FactMeta> = {}): Fact {
  counter += 1;
  return {
    ...input,
    id: `f${counter}`,
    userId: "u1",
    strength: "hard",
    scope: "permanent",
    conversationId: null,
    status: "active",
    supersedesId: null,
    sourceQuote: "test",
    confidence: 1,
    decidedBy: "rule",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, counter)),
    ...meta,
  } as Fact;
}
