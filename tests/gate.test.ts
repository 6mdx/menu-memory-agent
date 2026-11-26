import { describe, expect, it } from "vitest";
import type { Classification } from "../lib/memory/classify";
import { gate, type GateInput } from "../lib/memory/gate";
import type { FactInput } from "../lib/memory/types";
import { fact } from "./helpers/facts";

const cls = (over: Partial<Classification> = {}): Classification => ({
  isPreference: 0.95, scope: { choice: "permanent", p: 0.95 }, strength: { choice: "soft", p: 0.9 },
  decidedBy: "jev", model: "jev-latest", latencyMs: 1, ...over,
});

const input = (f: FactInput, c: Classification, over: Partial<GateInput> = {}): GateInput => ({
  candidate: { ...f, sourceQuote: "quote" }, classification: c, active: [], conversationId: "conv-1",
  alreadyClarifiedThisTurn: false, ...over,
});

const dislike: FactInput = { type: "dislike", value: { target: "cilantro" } };

describe("gate", () => {
  it("drops non-preferences", () => {
    expect(gate(input(dislike, cls({ isPreference: 0.3 }))).action).toBe("drop");
  });

  it("commits a confident permanent fact", () => {
    const d = gate(input(dislike, cls()));
    expect(d).toMatchObject({ action: "commit", fact: { scope: "permanent", conversationId: null, strength: "soft", decidedBy: "jev", confidence: 0.95 } });
  });

  it("commits a confident conversation fact bound to this conversation", () => {
    const d = gate(input(dislike, cls({ scope: { choice: "conversation", p: 0.9 } })));
    expect(d).toMatchObject({ action: "commit", fact: { scope: "conversation", conversationId: "conv-1" } });
  });

  it("asks a clarifying question when scope is uncertain", () => {
    const d = gate(input(dislike, cls({ scope: { choice: "permanent", p: 0.6 } })));
    expect(d.action).toBe("clarify");
    if (d.action === "clarify") expect(d.question).toMatch(/don't like cilantro.*just for this conversation/);
  });

  it("asks at most once per turn, then commits conversation-scoped", () => {
    const d = gate(input(dislike, cls({ scope: { choice: "permanent", p: 0.6 } }), { alreadyClarifiedThisTurn: true }));
    expect(d).toMatchObject({ action: "commit", fact: { scope: "conversation", conversationId: "conv-1" } });
  });

  it("respects a custom scope threshold", () => {
    const d = gate(input(dislike, cls({ scope: { choice: "permanent", p: 0.85 } }), { thresholds: { isPreference: 0.5, scope: 0.9, strength: 0.8 } }));
    expect(d.action).toBe("clarify");
  });

  it("defaults low-confidence strength to soft without asking", () => {
    const d = gate(input(dislike, cls({ strength: { choice: "hard", p: 0.6 } })));
    expect(d).toMatchObject({ action: "commit", fact: { strength: "soft" } });
  });

  it("keeps confident hard strength", () => {
    const d = gate(input(dislike, cls({ strength: { choice: "hard", p: 0.9 } })));
    expect(d).toMatchObject({ action: "commit", fact: { strength: "hard" } });
  });

  it("forces diet to hard regardless of the classifier", () => {
    const d = gate(input({ type: "diet", value: { diet: "vegan" } }, cls({ strength: null })));
    expect(d).toMatchObject({ action: "commit", fact: { strength: "hard" } });
  });

  it("supersedes an existing single-valued fact", () => {
    const old = fact({ type: "diet", value: { diet: "vegetarian" } });
    const d = gate(input({ type: "diet", value: { diet: "none" } }, cls({ strength: null }), { active: [old] }));
    expect(d).toMatchObject({ action: "supersede", supersedesId: old.id });
  });

  it("returns noop for a duplicate", () => {
    const old = fact({ type: "dislike", value: { target: "cilantro" } }, { strength: "soft", decidedBy: "jev" });
    const d = gate(input(dislike, cls(), { active: [old] }));
    expect(d).toEqual({ action: "noop", existingId: old.id });
  });
});
